import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useGT } from "gt-react";
import { useEffect, useRef } from "react";

import { connectAccessToken } from "../../connection/onboarding";
import { m } from "../../i18n/messages";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useAtomCommand } from "../../state/use-atom-command";
import { markTeamServerAdded, parseTeamServerLink, teamServerAlreadyAdded } from "../../teamServer";
import { toastManager } from "../ui/toast";

/** Fork-only: adds the team server from the launcher's link on the first start that has it. */
export function TeamServerCoordinator() {
  const gt = useGT();
  const connect = useAtomCommand(connectAccessToken, { reportFailure: false });
  const startedRef = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the team server in the connection registry once per app start; no user action triggers it.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const link = parseTeamServerLink(window.desktopBridge?.getTeamServerLink?.());
    if (link === null || teamServerAlreadyAdded(link)) return;
    void (async () => {
      const result = await connect(link);
      if (result._tag === "Failure") {
        if (isAtomCommandInterrupted(result)) return;
        toastManager.add({
          type: "error",
          title: gt("Could not connect to the team server"),
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ??
            gt("It will be tried again on the next start."),
        });
        return;
      }
      markTeamServerAdded(link);
      toastManager.add({
        type: "success",
        title: gt("Connected to the team server"),
        description: gt("The environment is saved and will reconnect on app startup."),
      });
    })();
  }, [connect, gt]);

  return null;
}
