import type { ForkTelegramAccount } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import * as Hash from "effect/Hash";
import { ownersOfThread } from "../../threadOwnership.logic";

export type Account = typeof ForkTelegramAccount.Type;
export function telegramOwner(shell: EnvironmentThreadShell) {
  if (shell.archivedAt || shell.deletedAt) return null;
  const owners = ownersOfThread(shell.source.tags);
  return owners.length === 1 ? owners[0] : null;
}
export function telegramTarget(shell: EnvironmentThreadShell, account: Account, project: string) {
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const key = scopedThreadKey(ref);
  const code = (Hash.string(key) >>> 0).toString(36);
  const label = "#" + code + " · " + project + " / " + shell.title;
  const busy =
    isThreadWorking(shell) ||
    shell.hasPendingApprovals ||
    shell.hasPendingUserInput ||
    shell.pendingSubagentRequest != null ||
    shell.latestRun?.status === "waiting";
  return { ref, key, code, account, label, busy, shell };
}
export type Target = ReturnType<typeof telegramTarget>;

export function routeTelegram(targets: readonly Target[], id: string, text: string) {
  const mine = targets.filter((t) => t.account.id === id);
  const task = /^\/run\s+#?([a-z0-9]+)\s+([\s\S]+)$/i.exec(text.trim());
  if (task) {
    const matches = mine.filter((t) => t.code === task[1]?.toLowerCase());
    if (matches.length === 1 && matches[0]!.account.commands && task[2]?.trim())
      return { kind: "run" as const, target: matches[0]!, prompt: task[2].trim() };
  }
  const list = /^\/(chats|status)(?:\s+(\d+))?$/i.exec(text.trim());
  if (!list) return { kind: "help" as const };
  const all = list[1]?.toLowerCase() === "chats";
  const rows = mine
    .filter((t) => all || t.busy)
    .sort(
      (a, b) =>
        Number(b.busy) - Number(a.busy) || b.shell.updatedAt.localeCompare(a.shell.updatedAt),
    );
  const page = Math.min(
    Math.max(1, Number(list[2] ?? 1)),
    Math.max(1, Math.ceil(rows.length / 12)),
  );
  return {
    kind: "list" as const,
    rows: rows.slice((page - 1) * 12, page * 12),
    next: page * 12 < rows.length ? (all ? "/chats " : "/status ") + (page + 1) : null,
  };
}
