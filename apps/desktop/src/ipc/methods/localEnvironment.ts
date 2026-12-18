import { telegramVault } from "../../window/ForkTelegramVault.ts";
import * as Effect from "effect/Effect";
import * as Clock from "effect/Clock";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { ForkTelegramCommand, ForkTelegramResult } from "@t3tools/contracts";
import * as Electron from "electron";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import { createTelegramBridge } from "../../window/ForkTelegram.ts";
import { setForkPendingCount } from "../../window/ForkTray.ts";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopLifecycle from "../../app/DesktopLifecycle.ts";
import * as DesktopAppSettings from "../../settings/DesktopAppSettings.ts";
import * as IpcChannels from "../channels.ts";
import { makeIpcMethod, makeSyncIpcMethod } from "../DesktopIpc.ts";

let telegram: ReturnType<typeof createTelegramBridge> | undefined;
const makeBridge = (platform: NodeJS.Platform) =>
  createTelegramBridge(async (tunnel) => {
    const session = Electron.session.fromPartition(
      tunnel ? "fork-telegram-tunnel" : "fork-telegram",
    );
    if (tunnel) await session.setProxy({ proxyRules: "http://127.0.0.1:2080" });
    return (url, init) => session.fetch(url, init);
  }, telegramVault(platform));
let boundWindow: number | undefined;
const isMainWindow = Effect.fn("desktop.ipc.fork.isMainWindow")(function* (
  sender: number | undefined,
) {
  const window = yield* (yield* ElectronWindow.ElectronWindow).main;
  if (Option.isNone(window) || window.value.webContents.id !== sender) return false;
  if (boundWindow !== sender) {
    boundWindow = sender;
    window.value.once("closed", () => {
      if (boundWindow !== sender) return;
      boundWindow = undefined;
      telegram?.stop();
      setForkPendingCount(0);
    });
  }
  return true;
});

export const forkPendingCount = makeIpcMethod({
  channel: IpcChannels.FORK_PENDING_COUNT_CHANNEL,
  payload: Schema.Int,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.fork.pending")(function* (count, event) {
    if (yield* isMainWindow(event?.sender.id)) setForkPendingCount(Math.max(0, count));
  }),
});
export const forkTelegram = makeIpcMethod({
  channel: IpcChannels.FORK_TELEGRAM_CHANNEL,
  payload: ForkTelegramCommand,
  result: ForkTelegramResult,
  handler: Effect.fn("desktop.ipc.fork.telegram")(function* (command, event) {
    if (!(yield* isMainWindow(event?.sender.id))) return { ok: false };
    const clock = yield* Clock.Clock;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const bridge = (telegram ??= makeBridge(environment.platform));
    return yield* Effect.promise(() =>
      bridge.invoke(command, () => clock.currentTimeMillisUnsafe()),
    );
  }),
});

export const getLocalEnvironmentEnabled = makeSyncIpcMethod({
  channel: IpcChannels.GET_LOCAL_ENVIRONMENT_ENABLED_CHANNEL,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.localEnvironment.getEnabled")(function* () {
    const appSettings = yield* DesktopAppSettings.DesktopAppSettings;
    return (yield* appSettings.get).localEnvironmentEnabled;
  }),
});

export const setLocalEnvironmentEnabled = makeIpcMethod({
  channel: IpcChannels.SET_LOCAL_ENVIRONMENT_ENABLED_CHANNEL,
  payload: Schema.Boolean,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.localEnvironment.setEnabled")(function* (enabled) {
    const appSettings = yield* DesktopAppSettings.DesktopAppSettings;
    const lifecycle = yield* DesktopLifecycle.DesktopLifecycle;
    const change = yield* appSettings.setLocalEnvironmentEnabled(enabled);
    if (change.changed) {
      yield* lifecycle.relaunch(`localEnvironmentEnabled=${enabled}`);
    }
  }),
});

/** Fork-only: the team server this app connects to on its own; null outside the fork launcher. */
export const getTeamServerLink = makeSyncIpcMethod({
  channel: IpcChannels.GET_TEAM_SERVER_LINK_CHANNEL,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.localEnvironment.getTeamServerLink")(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    return Option.getOrNull(environment.teamServerLink);
  }),
});

// A background service sharing this app's T3 home records its environment ID in the same state dir.
export const getHostEnvironmentId = makeIpcMethod({
  channel: IpcChannels.GET_HOST_ENVIRONMENT_ID_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.localEnvironment.getHostEnvironmentId")(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const fileSystem = yield* FileSystem.FileSystem;
    const contents = yield* fileSystem
      .readFileString(environment.path.join(environment.stateDir, "environment-id"))
      .pipe(Effect.orElseSucceed(() => ""));
    return contents.trim() || null;
  }),
});
