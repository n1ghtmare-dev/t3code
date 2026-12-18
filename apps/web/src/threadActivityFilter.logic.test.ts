import { describe, expect, it } from "vite-plus/test";

import { filterThreadsByActivity } from "./threadActivityFilter.logic";

const NOW = Date.parse("2026-12-18T12:00:00.000Z");

function thread(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    hasActionableProposedPlan: false,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    runtime: null,
    latestRun: null,
    latestUserMessageAt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  } as never as Parameters<typeof filterThreadsByActivity>[0][number] & { id: string };
}

const ids = (list: readonly { id: string }[]) => list.map((t) => t.id);

describe("filterThreadsByActivity", () => {
  const old = thread("old");
  const recent = thread("recent", { latestUserMessageAt: "2026-12-18T02:00:00.000Z" });
  const waiting = thread("waiting", { hasPendingApprovals: true });
  const delegated = thread("delegated", { pendingSubagentRequest: "user_input" });

  it("lists everything without a filter", () => {
    expect(ids(filterThreadsByActivity([old, recent], null, NOW, () => false))).toEqual([
      "old",
      "recent",
    ]);
  });

  it("keeps threads used in the last 24 hours and those in work", () => {
    expect(
      ids(filterThreadsByActivity([old, recent, waiting, delegated], "recent", NOW, () => false)),
    ).toEqual(["recent", "waiting", "delegated"]);
  });

  it("keeps only threads in work, plus the open one", () => {
    expect(
      ids(
        filterThreadsByActivity(
          [old, recent, waiting, delegated],
          "working",
          NOW,
          (t) => t.id === "old",
        ),
      ),
    ).toEqual(["old", "waiting", "delegated"]);
  });

  it.each([
    ["recent", 24],
    ["recent48", 48],
    ["recent72", 72],
  ] as const)("uses an inclusive rolling window for %s", (filter, hours) => {
    const edge = NOW - hours * 3600000;
    const at = (time: number) =>
      thread(String(time), { latestUserMessageAt: new Date(time).toISOString() });
    expect(
      ids(filterThreadsByActivity([at(edge - 1), at(edge), waiting], filter, NOW, () => false)),
    ).toEqual([String(edge), "waiting"]);
  });
});
