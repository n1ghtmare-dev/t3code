import { create } from "zustand";
import type { ForkTelegramCommand } from "@t3tools/contracts";
import type { Account } from "./telegramRoutes";
export interface Pair {
  owner: string;
  url: string;
  candidate?: Account;
}
export const useRemote = create<{
  session: string;
  accounts: readonly Account[];
  pair: Pair | null;
  ready: boolean;
  botConfigured: boolean;
  offline: boolean;
  failed: boolean;
  busy: boolean;
}>(() => ({
  session: "",
  accounts: [],
  pair: null,
  ready: false,
  botConfigured: false,
  offline: false,
  failed: false,
  busy: false,
}));
export const isMain =
  typeof window !== "undefined" &&
  !!window.desktopBridge?.forkTelegram &&
  new URLSearchParams(window.location.search).get("windowSlot") === "main";
export async function invoke(command: typeof ForkTelegramCommand.Type) {
  if (command.session !== useRemote.getState().session) return;
  return window.desktopBridge?.forkTelegram?.(command).catch(() => undefined);
}
export async function configure(
  command:
    | Extract<typeof ForkTelegramCommand.Type, { action: "pair" | "remove" | "confirm" }>
    | { action: "cancel"; session: string },
) {
  const { session, busy } = useRemote.getState();
  if (session !== command.session || busy) return;
  useRemote.setState({ busy: true, failed: false });
  const result = await invoke(command);
  if (useRemote.getState().session !== session) return;
  if (result?.ok && command.action === "pair" && result.url) {
    useRemote.setState({ busy: false, pair: { owner: command.owner, url: result.url } });
    await window.desktopBridge?.openExternal(result.url).catch(() => false);
  } else if (result?.ok) {
    useRemote.setState({
      busy: false,
      pair: null,
      ...(result.accounts
        ? { accounts: result.accounts, botConfigured: result.accounts.length > 0 }
        : {}),
    });
  } else useRemote.setState({ busy: false, failed: true });
}
