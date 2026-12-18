import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  resolveThreadActivityTimestamp,
  toSortableTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";

// Fork: narrows the sidebar to threads that are running now, or were used in the last day.
export type ThreadActivityFilter = "working" | "recent";

const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isThreadActivityFilter(value: unknown): value is ThreadActivityFilter {
  return value === "working" || value === "recent";
}

type ActivityThread = Parameters<typeof isThreadWorking>[0] &
  Pick<EnvironmentThreadShell, "latestUserMessageAt" | "latestRun" | "updatedAt">;

/** A thread is in work while its agent runs or waits for an approval or an answer. */
function isThreadInWork(thread: ActivityThread): boolean {
  return (
    isThreadWorking(thread) ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null
  );
}

export function filterThreadsByActivity<T extends ActivityThread>(
  threads: readonly T[],
  filter: ThreadActivityFilter | null,
  nowMs: number,
  isOpenThread: (thread: T) => boolean,
): readonly T[] {
  if (filter === null) return threads;
  return threads.filter((thread) => {
    if (isOpenThread(thread)) return true;
    if (filter === "working") return isThreadInWork(thread);
    if (isThreadInWork(thread)) return true;
    const at = toSortableTimestamp(resolveThreadActivityTimestamp(thread) ?? undefined);
    return at !== null && nowMs - at <= RECENT_WINDOW_MS;
  });
}
