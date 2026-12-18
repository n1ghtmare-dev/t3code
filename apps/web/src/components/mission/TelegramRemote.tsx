import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, type ChatAttachment } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  useProjects,
  useQuietThreadShells,
  useThreadProjection,
  useThreadStatus,
  readThreadShell,
} from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import {
  readEnvironmentScope,
  useEnvironmentsWithScope,
  usePreparedConnection,
} from "../../state/session";
import { threadEnvironment, environmentThreadDetails } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { assetEnvironment } from "../../state/assets";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { resolveAssetUrl } from "../../assets/assetUrls";
import { newMessageId, randomUUID } from "../../lib/utils";
import { telegramAnswers } from "./telegramAnswers";
import { telegramOwner, telegramTarget, routeTelegram, type Target } from "./telegramRoutes";
import { configure, invoke, useRemote, isMain } from "./telegramSession";

function allowed(session: string, target: Target) {
  const state = useRemote.getState();
  const shell = readThreadShell(target.ref);
  return (
    state.session === session &&
    state.accounts.some((a) => a.id === target.account.id) &&
    shell != null &&
    telegramOwner(shell) === target.account.owner &&
    readEnvironmentScope(target.ref.environmentId, AuthOrchestrationOperateScope)
  );
}

function useTargets() {
  const accounts = useRemote((s) => s.accounts);
  const shells = useQuietThreadShells();
  const { environments } = useEnvironments();
  const granted = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const projects = useProjects();
  const names = new Map(projects.map((p) => [JSON.stringify([p.environmentId, p.id]), p.title]));
  const owners = new Map(accounts.map((a) => [a.owner, a]));
  return shells.flatMap((shell) => {
    const owner = telegramOwner(shell);
    const account = owner ? owners.get(owner) : null;
    if (!account || !granted.has(shell.environmentId)) return [];
    return [
      telegramTarget(
        shell,
        account,
        names.get(JSON.stringify([shell.environmentId, shell.projectId])) ?? shell.projectId,
      ),
    ];
  });
}

export function TelegramCoordinator() {
  const session = useRemote((s) => s.session);
  const active = useRemote((s) => s.accounts.length > 0 || s.pair !== null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Restore encrypted account bindings from the desktop host.
  useEffect(() => {
    if (!isMain) return;
    const key = randomUUID();
    useRemote.setState({
      session: key,
      accounts: [],
      ready: false,
      botConfigured: false,
      pair: null,
      failed: false,
      busy: false,
      offline: false,
    });
    void invoke({ action: "open", session: key }).then((result) => {
      if (useRemote.getState().session === key)
        useRemote.setState({
          ready: !!result?.ok,
          botConfigured: result?.botConfigured === true,
          accounts: result?.accounts ?? [],
          failed: !result?.ok,
        });
    });
    return () => {
      useRemote.setState({ session: "", accounts: [], pair: null });
    };
  }, []);
  return active && session ? <TelegramSession key={session} session={session} /> : null;
}

type Replies = Map<string, number>;
function replyKey(target: Target, requestId: string) {
  return JSON.stringify([target.account.id, target.key, requestId]);
}

function TelegramSession({ session }: { session: string }) {
  const gt = useGT();
  const targets = useTargets();
  const [since] = useState(Date.now);
  const [replies] = useState<Replies>(() => new Map());
  const [delivered, setDelivered] = useState(() => new Map<string, string>());
  const [refresh, setRefresh] = useState(0);
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const receive = useEffectEvent(async (id: string, text: string, replyTo: number | null) => {
    const account = useRemote.getState().accounts.find((a) => a.id === id);
    if (!account) return;
    const send = (body: string) => invoke({ action: "send", id, session, text: body });
    const help = account.commands
      ? gt("Use /status, /chats or /run #code task. Reply directly to a question.")
      : "/status · /chats";
    const route = routeTelegram(targets, id, text);
    if (replyTo !== null && account.commands) {
      for (const target of targets) {
        if (
          target.account.id !== id ||
          !target.shell.hasPendingUserInput ||
          !allowed(session, target)
        )
          continue;
        const requests = appAtomRegistry.get(
          environmentThreadDetails.pendingRequestsAtom(target.ref),
        );
        const question = requests?.userInputs.find(
          (q) => replies.get(replyKey(target, q.requestId)) === replyTo,
        );
        if (!question || question.responseCapability === "not_resumable") continue;
        const answers = telegramAnswers(question.questions, text);
        if (!answers) {
          await send(gt("Use one answer per line and exact option labels."));
          return;
        }
        const { environmentId, threadId } = target.ref;
        const result = await respond({
          environmentId,
          input: { threadId, requestId: question.requestId, answers },
        });
        if (result._tag === "Success") replies.set(replyKey(target, question.requestId), -1);
        await send(result._tag === "Success" ? gt("Sent") : gt("Failed to submit user input."));
        return;
      }
      await send(help);
      return;
    }
    if (route.kind === "list") {
      const list = route.rows
        .filter((t) => allowed(session, t))
        .map(
          (t) =>
            t.label.replace(/\s+/g, " ").slice(0, 175) +
            "\n" +
            (t.shell.latestRun?.status ?? gt("Idle")) +
            " · " +
            t.shell.modelSelection.model.slice(0, 60),
        );
      await send(
        [...(list.length ? list : [gt("No agents running.")]), route.next, help]
          .filter(Boolean)
          .join("\n\n"),
      );
      return;
    }
    if (route.kind !== "run" || !allowed(session, route.target)) {
      await send(help);
      return;
    }
    const { target, prompt } = route;
    const { environmentId, threadId } = target.ref;
    const shell = readThreadShell(target.ref);
    if (!shell || telegramTarget(shell, account, "").busy) {
      await send(gt("In progress"));
      return;
    }
    const result = await start({
      environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text: prompt, attachments: [] },
        modelSelection: shell.modelSelection,
        runtimeMode: "approval-required",
        interactionMode: shell.interactionMode,
        createdAt: new Date().toISOString(),
      },
    });
    await send(
      target.label + "\n" + (result._tag === "Success" ? gt("Sent") : gt("Failed to start turn.")),
    );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- One long poll serves all linked profiles on this desktop.
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function poll() {
      if (stopped) return;
      const result = await invoke({ action: "poll", session });
      if (stopped || useRemote.getState().session !== session) return;
      const { pair } = useRemote.getState();
      useRemote.setState({ offline: !result?.ok });
      if (pair && result?.candidate?.owner === pair.owner && !pair.candidate)
        useRemote.setState({ pair: { ...pair, candidate: result.candidate } });
      if (pair && result?.expired) {
        await configure({ action: "cancel", session });
        useRemote.setState({ failed: true });
      }
      for (const message of result?.messages ?? []) {
        if (stopped) return;
        await receive(message.id, message.text, message.replyTo);
      }
      if (!stopped && result?.ok) setRefresh((n) => n + 1);
      if (!stopped) timer = window.setTimeout(() => void poll(), result?.ok ? 50 : 5000);
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [session]);

  return (
    <>
      {targets.map((target) => {
        const run = target.shell.latestRun;
        const key = JSON.stringify([target.account.id, target.key]);
        const finished =
          !!run?.completedAt &&
          Date.parse(run.completedAt) >= Math.max(since, target.account.linkedAt ?? 0) &&
          delivered.get(key) !== run.runId;
        if (!finished && !target.shell.hasPendingUserInput && !target.shell.hasPendingApprovals)
          return null;
        return (
          <Notifications
            key={key}
            session={session}
            target={target}
            replies={replies}
            refresh={refresh}
            finished={finished}
            delivered={(id) => setDelivered((old) => new Map(old).set(key, id))}
          />
        );
      })}
    </>
  );
}

function Notifications({
  session,
  target,
  replies,
  refresh,
  finished,
  delivered,
}: {
  session: string;
  target: Target;
  replies: Replies;
  refresh: number;
  finished: boolean;
  delivered: (id: string) => void;
}) {
  const gt = useGT();
  const { ref, shell, account: link } = target;
  const { id } = link;
  const { environmentId } = ref;
  const projection = useThreadProjection(ref)?.projection;
  const status = useThreadStatus(ref);
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const connection = usePreparedConnection(environmentId);
  const asset = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const completed = useRef<string | null>(null);
  const current = () => allowed(session, target);
  const send = async (text: string) => {
    if (!current()) return;
    const result = await invoke({ action: "send", id, session, text });
    return result?.messageId;
  };
  const sendFile = async (file: ChatAttachment) => {
    if (!current() || file.sizeBytes > 10 * 1024 * 1024 || connection._tag !== "Some") return false;
    const signed = await asset({
      environmentId,
      input: {
        resource: {
          _tag: "attachment",
          attachmentId: file.id,
          fileName: file.name,
          mimeType: file.mimeType,
        },
      },
    });
    if (signed._tag === "Failure") return false;
    const url = resolveAssetUrl(connection.value.httpBaseUrl, signed.value.relativeUrl);
    if (!url) return false;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!response.ok || !current()) return false;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== file.sizeBytes || !current()) return false;
    return (await invoke?.({ action: "file", id, session, bytes, name: file.name }))?.ok;
  };

  const notify = useEffectEvent(async () => {
    if (!current() || status !== "live" || !projection) return;
    const pending = [...(requests?.userInputs ?? []), ...(requests?.approvals ?? [])];

    for (const request of pending) {
      if (replies.has(replyKey(target, request.requestId))) continue;
      replies.set(replyKey(target, request.requestId), -1);
      const body =
        "questions" in request
          ? request.questions
              .map((q) => [q.question, ...q.options.map((o) => "• " + o.label)].join("\n"))
              .join("\n\n")
          : gt("Approval needed in T3 Code");
      const messageId = await send(target.label + "\n\n" + body);
      if (messageId && replies.has(replyKey(target, request.requestId)))
        replies.set(replyKey(target, request.requestId), messageId);
      else replies.delete(replyKey(target, request.requestId));
    }
    const run = shell.latestRun;
    if (
      !finished ||
      !run?.completedAt ||
      run.runId === completed.current ||
      !projection.runs.some((r) => r.id === run.runId && r.status === run.status)
    )
      return;
    const messages = projection.turnItems.filter(
      (item) => item.runId === run.runId && item.type === "assistant_message",
    );
    const final = messages.at(-1);
    if (final?.type === "assistant_message" && final.streaming) return;
    completed.current = run.runId;
    const body = final?.type === "assistant_message" ? final.text : "";
    const text = target.label + " · " + run.status + "\n\n" + body;
    const sent = await send(text.slice(0, 3900));
    if (!sent) {
      if (completed.current === run.runId) completed.current = null;
      return;
    }
    for (let i = 3900; i < text.length && current(); i += 3900) {
      if (!(await send(text.slice(i, i + 3900)))) break;
    }
    if (link.files) {
      for (const message of messages) {
        if (message.type !== "assistant_message") continue;
        for (const file of message.attachments ?? []) {
          if (!(await sendFile(file).catch(() => false)))
            await send(gt("Could not send attachment.") + " " + file.name);
        }
      }
    }
    delivered(run.runId);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Mirror pending requests and completed runs to the linked private chat.
  useEffect(() => {
    if (status === "live" && projection && (requests || finished) && refresh >= 0) void notify();
  }, [status, projection, requests, finished, refresh]);
  return null;
}
