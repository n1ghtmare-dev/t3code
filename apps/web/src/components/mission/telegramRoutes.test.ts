import { expect, it } from "vite-plus/test";
import { EnvironmentId } from "@t3tools/contracts";
import { makeThreadFixture } from "../../test-fixtures";
import { telegramOwner, telegramTarget, routeTelegram } from "./telegramRoutes";
const alex = { owner: "Alex", id: "a", commands: true, files: false, name: "@a" };
const sam = { ...alex, owner: "Sam", id: "b" };
function thread(tags: string[], env = "local") {
  const shell = makeThreadFixture({ environmentId: EnvironmentId.make(env) });
  return { ...shell, source: { ...shell.source, tags } };
}
it("does not export shared, unassigned or archived threads", () => {
  expect(telegramOwner(thread(["by:Alex"]))).toBe("Alex");
  expect(telegramOwner(thread(["by:Alex", "by:Sam"]))).toBeNull();
  expect(telegramOwner(thread([]))).toBeNull();
  expect(telegramOwner({ ...thread(["by:Alex"]), archivedAt: "2026-01-01" })).toBeNull();
});
it("routes commands within one linked profile, independent of title and list order", () => {
  const a = telegramTarget(thread(["by:Alex"]), alex, "Music");
  const b = telegramTarget(thread(["by:Sam"], "remote"), sam, "Music");
  const c = telegramTarget(thread(["by:Alex"], "other"), alex, "Music");
  const run = "/run #" + a.code + " do something";
  expect(routeTelegram([b, c, a], "a", "/chats")).toMatchObject({
    kind: "list",
    rows: expect.arrayContaining([a, c]),
  });
  expect(routeTelegram([b, c, a], "b", "/chats")).toMatchObject({ kind: "list", rows: [b] });
  expect(routeTelegram([b, c, a], "a", run)).toMatchObject({
    kind: "run",
    target: a,
    prompt: "do something",
  });
  expect(routeTelegram([a, b, c], "b", run).kind).toBe("help");
  expect(routeTelegram([a, { ...c, code: a.code }], "a", run).kind).toBe("help");
  expect(routeTelegram([{ ...a, account: { ...alex, commands: false } }], "a", run).kind).toBe(
    "help",
  );
});
