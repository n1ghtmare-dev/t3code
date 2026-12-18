import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  type ScopedThreadRef,
  type ChatAttachment,
} from "@t3tools/contracts";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useGT } from "gt-react";
import { useState, useEffect, useEffectEvent, useRef } from "react";
import { create } from "zustand";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { useThreadShell, useThreadProjection, useThreadStatus } from "../../state/entities";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  usePreparedConnection,
} from "../../state/session";
import { threadEnvironment, environmentThreadDetails } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { assetEnvironment } from "../../state/assets";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { resolveAssetUrl } from "../../assets/assetUrls";
import { newMessageId, randomUUID } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { telegramAnswers } from "./telegramAnswers";

interface Link {
  session: string;
  ref: ScopedThreadRef;
  title: string;
  baseline: string | null;
  commands: boolean;
  files: boolean;
}
const useRemote = create<{
  link: Link | null;
  status: "idle" | "connecting" | "failed" | "online" | "offline";
}>(() => ({ link: null, status: "idle" }));
const invoke = typeof window === "undefined" ? undefined : window.desktopBridge?.forkTelegram;
const main =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("windowSlot") === "main";

function disconnect() {
  const { link } = useRemote.getState();
  useRemote.setState({ link: null, status: "idle" });
  if (link) void invoke?.({ session: link.session, action: "disconnect" }).catch(() => undefined);
}

export function TelegramSettings() {
  const gt = useGT();
  const { link, status } = useRemote();
  const ref = useThreadRouteRef();
  const shell = useThreadShell(ref);
  const canOperate = useEnvironmentScope(ref?.environmentId ?? null, AuthOrchestrationOperateScope);
  const [commands, setCommands] = useState(false);
  const [files, setFiles] = useState(false);
  const [tunnel, setTunnel] = useState(false);
  if (!invoke || !main)
    return (
      <p className="text-sm text-muted-foreground">
        {gt("Open the main desktop window to connect Telegram.")}
      </p>
    );
  if (link)
    return (
      <div className="mx-auto max-w-lg space-y-3 text-sm">
        <p className="font-semibold">{link.title}</p>
        <p>
          {status === "connecting"
            ? gt("Connecting…")
            : status === "offline"
              ? gt("Telegram unavailable. Retrying…")
              : gt("Connected")}
        </p>
        <p className="text-muted-foreground">
          {link.commands
            ? gt("Use /status or /run followed by a task. Reply to a question to answer it.")
            : gt("Notifications only")}
        </p>
        <Button variant="outline" onClick={disconnect}>
          {gt("Disconnect")}
        </Button>
      </div>
    );
  if (!ref || !shell || !canOperate || shell.archivedAt)
    return <p>{gt("Open a thread you can operate first.")}</p>;
  return (
    <form
      className="mx-auto max-w-lg space-y-4 text-sm"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const session = randomUUID();
        const baseline = shell.latestRun?.completedAt ? shell.latestRun.runId : null;
        useRemote.setState({
          status: "connecting",
          link: { session, ref, title: shell.title, baseline, commands, files },
        });
        form.reset();
        const result = await invoke({
          action: "connect",
          session,
          token: String(fields.get("token")).trim(),
          chatId: String(fields.get("id")).trim(),
          tunnel,
        }).catch(() => null);
        if (useRemote.getState().link?.session !== session) return;
        useRemote.setState(result?.ok ? { status: "online" } : { status: "failed", link: null });
      }}
    >
      <p className="font-semibold">{shell.title}</p>
      <p className="text-muted-foreground">
        {gt(
          "Send /start to a dedicated bot first. This thread’s questions and results will go to your private chat while the main window stays open. The token is kept in memory only.",
        )}
      </p>
      <Input
        required
        type="password"
        autoComplete="off"
        name="token"
        aria-label={gt("Bot token")}
        placeholder={gt("Bot token")}
      />
      <Input
        required
        inputMode="numeric"
        pattern="[0-9]+"
        name="id"
        aria-label={gt("Your Telegram user ID")}
        placeholder={gt("Your Telegram user ID")}
      />
      <label className="flex items-center gap-2">
        <Checkbox checked={commands} onCheckedChange={setCommands} />
        {gt("Allow replies and /run with approval required")}
      </label>
      <label className="flex items-center gap-2">
        <Checkbox checked={files} onCheckedChange={setFiles} />
        {gt("Forward attached screenshots and files up to 10 MB")}
      </label>
      <label className="flex items-center gap-2">
        <Checkbox checked={tunnel} onCheckedChange={setTunnel} />
        {gt("Use local TunnelKeeper")}
      </label>
      {status === "failed" ? (
        <p className="text-destructive" role="alert">
          {gt("Could not connect. Check the bot token, user ID and /start.")}
        </p>
      ) : null}
      <Button type="submit">{gt("Connect")}</Button>
    </form>
  );
}

export function TelegramCoordinator() {
  const { link, status } = useRemote();
  return link && status !== "connecting" ? (
    <TelegramSession key={link.session} link={link} />
  ) : null;
}

function TelegramSession({ link }: { link: Link }) {
  const gt = useGT();
  const { ref, session } = link;
  const { environmentId, threadId } = ref;
  const shell = useThreadShell(ref);
  const projection = useThreadProjection(ref)?.projection;
  const status = useThreadStatus(ref);
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const connection = usePreparedConnection(environmentId);
  const asset = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const replies = useRef(new Map<string, number>());
  const completed = useRef(link.baseline);
  const current = () =>
    useRemote.getState().link?.session === session &&
    readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const send = async (text: string) => {
    if (!current()) return;
    const result = await invoke?.({ action: "send", session, text }).catch(() => null);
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
    return (await invoke?.({ action: "file", session, bytes, name: file.name }))?.ok;
  };
  const receive = useEffectEvent(async (text: string, replyTo: number | null) => {
    if (!current() || !shell || status !== "live" || shell.archivedAt || shell.deletedAt) return;
    const busy =
      isThreadWorking(shell) ||
      shell.hasPendingApprovals ||
      shell.hasPendingUserInput ||
      shell.pendingSubagentRequest != null ||
      shell.latestRun?.status === "waiting";
    if (text === "/status" || !link.commands) {
      await send(
        shell.title +
          "\n" +
          (shell.latestRun?.status ?? gt("Idle")) +
          " · " +
          shell.modelSelection.model,
      );
      return;
    }
    const question = requests?.userInputs.find((q) => replies.current.get(q.requestId) === replyTo);
    if (question && question.responseCapability !== "not_resumable") {
      const answers = telegramAnswers(question.questions, text);
      if (!answers) {
        await send(gt("Use one answer per line and exact option labels."));
        return;
      }
      const result = await respond({
        environmentId,
        input: { threadId, requestId: question.requestId, answers },
      });
      if (result._tag === "Success") replies.current.set(question.requestId, -1);
      await send(result._tag === "Success" ? gt("Sent") : gt("Failed to submit user input."));
      return;
    }
    const prompt = replyTo === null && text.startsWith("/run ") ? text.slice(5).trim() : "";
    if (!prompt || busy) {
      await send(
        busy
          ? gt("In progress")
          : gt("Use /status or /run followed by a task. Reply to a question to answer it."),
      );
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
    await send(result._tag === "Success" ? gt("Sent") : gt("Failed to start turn."));
  });
  const notify = useEffectEvent(async () => {
    if (
      !current() ||
      !shell ||
      status !== "live" ||
      !projection ||
      shell.archivedAt ||
      shell.deletedAt
    )
      return;
    const pending = [...(requests?.userInputs ?? []), ...(requests?.approvals ?? [])];
    for (const id of replies.current.keys())
      if (!pending.some((q) => q.requestId === id)) replies.current.delete(id);
    for (const request of pending) {
      if (replies.current.has(request.requestId)) continue;
      replies.current.set(request.requestId, -1);
      const body =
        "questions" in request
          ? request.questions
              .map((q) => [q.question, ...q.options.map((o) => "• " + o.label)].join("\n"))
              .join("\n\n")
          : gt("Approval needed in T3 Code");
      const messageId = await send(shell.title + "\n\n" + body);
      if (messageId && replies.current.has(request.requestId))
        replies.current.set(request.requestId, messageId);
      else replies.current.delete(request.requestId);
    }
    const run = shell.latestRun;
    if (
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
    const text = shell.title + " · " + run.status + "\n\n" + body;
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
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Long poll only for the lifetime of this Telegram session.
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function poll() {
      if (stopped || !invoke) return;
      const result = await invoke({ action: "poll", session }).catch(() => null);
      if (stopped || useRemote.getState().link?.session !== session) return;
      useRemote.setState({ status: result?.ok ? "online" : "offline" });
      for (const message of result?.messages ?? []) {
        if (stopped) return;
        await receive(message.text, message.replyTo);
      }
      if (!stopped && result?.ok) void notify();
      if (!stopped) timer = window.setTimeout(() => void poll(), result?.ok ? 50 : 5000);
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [session]);

  const run = shell?.latestRun;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Publish pending decisions and finished results to the linked bot.
  useEffect(() => {
    if (status === "deleted" || shell?.archivedAt || shell?.deletedAt) {
      disconnect();
      return;
    }
    if (
      canOperate &&
      status === "live" &&
      (requests || (run?.completedAt && projection?.runs && projection.turnItems))
    )
      void notify();
  }, [
    canOperate,
    status,
    shell?.archivedAt,
    shell?.deletedAt,
    requests,
    run,
    projection?.runs,
    projection?.turnItems,
  ]);
  return null;
}
