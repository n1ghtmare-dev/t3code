import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  resolveThreadActivityTimestamp,
  toSortableTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";

// Keep the stored "recent" key for existing 24-hour filters and workspaces.
export const activityHours = { recent: 24, recent48: 48, recent72: 72 } as const;
export type ThreadActivityFilter = "working" | keyof typeof activityHours;

export function isThreadActivityFilter(value: unknown): value is ThreadActivityFilter {
  return value === "working" || (typeof value === "string" && Object.hasOwn(activityHours, value));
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
    return at !== null && nowMs - at <= activityHours[filter] * 60 * 60 * 1000;
  });
}
