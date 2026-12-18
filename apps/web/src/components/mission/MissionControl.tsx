import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useNavigate } from "@tanstack/react-router";
import { latestProviderTurnTokenUsage } from "@t3tools/client-runtime/state/context-window";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import {
  ActivityIcon,
  ArrowUpRightIcon,
  CheckCircle2Icon,
  Columns2Icon,
  InboxIcon,
  LayoutDashboardIcon,
  SendIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useProjects, useQuietThreadProjection, useQuietThreadShells } from "../../state/entities";
import { environmentThreadDetails } from "../../state/threads";
import { filterThreadsByOwner, ownersOfThread } from "../../threadOwnership.logic";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { ChildApproval } from "../chat/ChildThreadApprovals";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { MissionQuestion } from "./MissionQuestion";
import { SavedWorkspaces } from "./SavedWorkspaces";
import { TelegramSettings } from "./TelegramSettings";

type Page = "running" | "waiting" | "spaces" | "telegram";
const refOf = (shell: EnvironmentThreadShell) => scopeThreadRef(shell.environmentId, shell.id);
const keyOf = (shell: EnvironmentThreadShell) => scopedThreadKey(refOf(shell));
const waiting = (shell: EnvironmentThreadShell) =>
  shell.hasPendingApprovals || shell.hasPendingUserInput;
const live = (shell: EnvironmentThreadShell) => !shell.archivedAt && !shell.deletedAt;

export function MissionControl() {
  const gt = useGT();
  const [page, setPage] = useState<Page | null>(null);
  const all = useQuietThreadShells();
  const owner = useUiStateStore((state) => state.sidebarOwnerFilter);
  const active = filterThreadsByOwner(
    all,
    owner,
    (shell) => shell.source.tags,
    () => false,
  )
    .filter((shell) => live(shell) && (waiting(shell) || isThreadWorking(shell)))
    .sort(
      (a, b) => Number(waiting(b)) - Number(waiting(a)) || a.updatedAt.localeCompare(b.updatedAt),
    );
  const count = useAtomValue(
    Atom.make((get) =>
      active.reduce((sum, shell) => {
        if (!waiting(shell)) return sum;
        const requests = get(environmentThreadDetails.pendingRequestsAtom(refOf(shell)));
        return (
          sum + Math.max(1, (requests?.approvals.length ?? 0) + (requests?.userInputs.length ?? 0))
        );
      }, 0),
    ),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Mirror the live queue in the native tray.
  useEffect(() => {
    void window.desktopBridge?.setForkPendingCount?.(count).catch(() => undefined);
  }, [count]);
  const title = gt("Mission Control");
  return (
    <div className="relative z-10 flex shrink-0 items-center [-webkit-app-region:no-drag]">
      <Button
        size="icon-sm"
        variant="ghost"
        title={title}
        aria-label={title}
        onClick={() => setPage("running")}
      >
        <LayoutDashboardIcon />
      </Button>
      {count > 0 ? (
        <Button
          size="compact"
          variant="default"
          title={gt("Waiting for me")}
          aria-label={gt("Waiting for me")}
          onClick={() => setPage("waiting")}
        >
          {count}
        </Button>
      ) : null}
      <Dialog
        open={page !== null}
        onOpenChange={(open) => {
          if (!open) setPage(null);
        }}
      >
        {page ? (
          <Dashboard page={page} active={active} all={all} count={count} change={setPage} />
        ) : null}
      </Dialog>
    </div>
  );
}

function Dashboard({
  page,
  active,
  all,
  count,
  change,
}: {
  page: Page;
  active: readonly EnvironmentThreadShell[];
  all: readonly EnvironmentThreadShell[];
  count: number;
  change: (page: Page | null) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const projects = useProjects();
  const [priority, setPriority] = useState<string | null>(null);
  const owner = useUiStateStore((state) => state.sidebarOwnerFilter);
  const open = (key: string | null) => {
    const ref = key ? parseScopedThreadKey(key) : null;
    change(null);
    if (ref)
      void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
    else void navigate({ to: "/" });
  };
  const rows =
    page === "waiting"
      ? active
          .filter(waiting)
          .sort((a, b) => Number(keyOf(b) === priority) - Number(keyOf(a) === priority))
      : active;
  const tabs = [
    { id: "running", label: gt("In progress"), icon: ActivityIcon, count: active.length },
    { id: "waiting", label: gt("Waiting for me"), icon: InboxIcon, count },
    { id: "spaces", label: gt("Workspaces"), icon: Columns2Icon },
    { id: "telegram", label: gt("Telegram"), icon: SendIcon },
  ] as const;
  return (
    <DialogPopup className="h-[min(80dvh,46rem)] max-w-4xl">
      <DialogHeader>
        <DialogTitle>{gt("Mission Control")}</DialogTitle>
        <div className="mt-2 grid grid-cols-2 gap-1 sm:flex sm:flex-wrap">
          {tabs.map((tab) => (
            <Button
              key={tab.id}
              size="compact"
              variant={tab.id === page ? "secondary" : "ghost"}
              aria-pressed={tab.id === page}
              onClick={() => {
                setPriority(null);
                change(tab.id);
              }}
            >
              <tab.icon />
              {tab.label}
              {"count" in tab ? <span className="tabular-nums">{tab.count}</span> : null}
            </Button>
          ))}
        </div>
      </DialogHeader>
      <DialogPanel key={page}>
        {page === "spaces" ? (
          <SavedWorkspaces available={new Set(all.filter(live).map(keyOf))} open={open} />
        ) : page === "telegram" ? (
          <TelegramSettings />
        ) : (
          <>
            {owner ? (
              <p className="mb-3 text-xs text-muted-foreground">
                {gt("Author")} · {owner}
              </p>
            ) : null}
            {rows.length === 0 ? (
              <div className="flex min-h-52 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
                <CheckCircle2Icon className="size-8" />
                {page === "waiting" ? gt("No requests waiting for you.") : gt("No agents running.")}
              </div>
            ) : null}
            <div
              className={
                page === "waiting"
                  ? "mx-auto max-w-2xl space-y-3"
                  : "grid grid-cols-1 gap-3 sm:grid-cols-2"
              }
            >
              {rows.map((shell) => (
                <MissionCard
                  key={keyOf(shell)}
                  shell={shell}
                  queue={page === "waiting"}
                  project={
                    projects.find(
                      (p) => p.environmentId === shell.environmentId && p.id === shell.projectId,
                    )?.title ?? shell.projectId
                  }
                  onOpen={() => open(keyOf(shell))}
                  onReview={() => {
                    setPriority(keyOf(shell));
                    change("waiting");
                  }}
                />
              ))}
            </div>
          </>
        )}
      </DialogPanel>
    </DialogPopup>
  );
}

function MissionCard({
  shell,
  project,
  queue,
  onOpen,
  onReview,
}: {
  shell: EnvironmentThreadShell;
  project: string;
  queue: boolean;
  onOpen: () => void;
  onReview: () => void;
}) {
  const gt = useGT();
  const thread = refOf(shell);
  const projection = useQuietThreadProjection(thread)?.projection;
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(thread));
  const run = shell.latestRun;
  const last = projection?.turnItems.findLast((item) => item.runId === run?.runId);
  const usage = projection
    ? latestProviderTurnTokenUsage(
        projection.providerTurns,
        projection,
        projection.providerThreads.find((provider) => provider.id === shell.activeProviderThreadId),
      )
    : null;
  const action =
    last?.type === "command_execution"
      ? last.input
      : last?.type === "file_change"
        ? last.fileName
        : last?.type === "dynamic_tool"
          ? last.toolName
          : last?.type === "assistant_message"
            ? gt("Writing")
            : last?.type === "reasoning"
              ? gt("Thinking")
              : null;
  const author = ownersOfThread(shell.source.tags).join(", ");
  return (
    <article className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-sm">
      <button className="group block w-full min-w-0 text-left" type="button" onClick={onOpen}>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            className={
              waiting(shell)
                ? "size-2 shrink-0 rounded-full bg-warning"
                : "size-2 shrink-0 rounded-full bg-success"
            }
          />
          <span className="truncate">
            {project}
            {author ? " · " + author : ""}
          </span>
          <ArrowUpRightIcon className="ml-auto size-4 shrink-0" />
        </span>
        <span className="mt-2 line-clamp-2 font-semibold break-words group-hover:underline">
          {shell.title}
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {shell.runtime?.providerName ?? shell.providerInstanceId} · {shell.modelSelection?.model}
        </span>
        {usage ? (
          <span>
            {usage.usedTokens.toLocaleString()} {gt("tokens")}
          </span>
        ) : null}
        {run?.startedAt || run?.requestedAt ? (
          <Elapsed start={run.startedAt ?? run.requestedAt ?? shell.updatedAt} />
        ) : null}
      </div>
      {queue ? (
        <>
          {requests?.approvals.map((approval) => (
            <ChildApproval
              key={approval.requestId}
              entry={{ title: shell.title, thread, approval }}
            />
          ))}
          {requests?.userInputs.map((request) => (
            <MissionQuestion key={request.requestId} request={request} thread={thread} />
          ))}
          {!requests?.approvals.length && !requests?.userInputs.length ? (
            <Button size="compact" variant="outline" onClick={onOpen}>
              {gt("Open the thread to review this request.")}
            </Button>
          ) : null}
        </>
      ) : waiting(shell) ? (
        <Button size="compact" variant="outline" onClick={onReview}>
          <InboxIcon />
          {gt("Waiting for me")}
        </Button>
      ) : (
        <div className="truncate rounded-lg bg-muted/60 px-2 py-1.5 font-mono text-xs">
          {action || gt("In progress")}
        </div>
      )}
    </article>
  );
}

function Elapsed({ start }: { start: string }) {
  const [now, setNow] = useState(Date.now);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep elapsed time in sync with the wall clock.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
  return (
    <span className="tabular-nums">
      {seconds >= 3600 ? Math.floor(seconds / 3600) + ":" : ""}
      {String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:
      {String(seconds % 60).padStart(2, "0")}
    </span>
  );
}
