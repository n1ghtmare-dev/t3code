import { useGT } from "gt-react";
import { useState } from "react";
import { SendIcon, CheckCircle2Icon } from "lucide-react";
import { useUiStateStore } from "../../uiStateStore";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Checkbox } from "../ui/checkbox";
import { QRCodeSvg } from "../ui/qr-code";
import { requestThreadOwnerName } from "../ThreadOwnerNameDialog";
import { useRemote, isMain, configure, invoke } from "./telegramSession";

export function TelegramSettings() {
  const gt = useGT();
  const name = useUiStateStore((s) => s.threadOwnerName);
  const { session, accounts, pair, ready, offline, failed, busy, botConfigured } = useRemote();
  const [commands, setCommands] = useState(false);
  const [files, setFiles] = useState(false);
  const [tunnel, setTunnel] = useState(false);
  if (!isMain)
    return (
      <p className="text-sm text-muted-foreground">
        {gt("Open the main desktop window to connect Telegram.")}
      </p>
    );
  const account = accounts.find((a) => a.owner === name);
  const commandHelp = gt("Use /status, /chats or /run #code task. Reply directly to a question.");
  return (
    <div className="mx-auto max-w-lg space-y-4 text-sm">
      <div className="flex items-center gap-2 font-semibold">
        <SendIcon className="size-4" />
        {gt("Telegram")} · {gt("Author")} · {pair?.owner ?? name ?? "…"}
      </div>
      {failed ? (
        <p role="alert" className="text-destructive">
          {gt(
            "Could not link Telegram. Check the bot token, secure storage and whether the account is already linked.",
          )}
        </p>
      ) : null}
      {offline ? <p role="status">{gt("Telegram unavailable. Retrying…")}</p> : null}
      {pair ? (
        <div className="space-y-3">
          {pair.candidate ? (
            <>
              <p>{gt("Confirm this Telegram account for the selected profile.")}</p>
              <p className="rounded-lg border p-3 font-medium">
                {pair.owner} → {pair.candidate.name}
              </p>
              {pair.owner === name ? (
                <Button
                  disabled={busy}
                  onClick={async () => {
                    const candidate = pair.candidate;
                    if (!candidate) return;
                    const { id } = candidate;
                    await configure({ action: "confirm", session, id });
                    if (useRemote.getState().accounts.some((a) => a.id === id)) {
                      await invoke({
                        action: "send",
                        id,
                        session,
                        text:
                          "T3 Code · " +
                          candidate.owner +
                          " ✓\n" +
                          (candidate.commands ? commandHelp : "/status · /chats"),
                      });
                    }
                  }}
                >
                  {gt("Confirm")}
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <p>
                {gt("Press Start in Telegram within five minutes, then confirm your account here.")}
              </p>
              <QRCodeSvg
                value={pair.url}
                size={180}
                level="M"
                marginSize={4}
                title={gt("Telegram")}
              />
              <Button
                disabled={busy}
                onClick={() => void window.desktopBridge?.openExternal(pair.url)}
              >
                {gt("Open Telegram")}
              </Button>
            </>
          )}{" "}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void configure({ action: "cancel", session })}
          >
            {gt("Cancel")}
          </Button>
        </div>
      ) : !name ? (
        <Button
          onClick={async () => {
            const owner = await requestThreadOwnerName(null);
            if (owner) useUiStateStore.getState().setThreadOwnerName(owner);
          }}
        >
          {gt("Set your profile name")}
        </Button>
      ) : account ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2">
            <CheckCircle2Icon className="size-4 text-success" />
            {account.name}
          </p>
          <p>{account.commands ? commandHelp : gt("Notifications only")}</p>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void configure({ action: "remove", session, id: account.id })}
          >
            {gt("Disconnect")}
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const fields = new FormData(form);
            form.reset();
            await configure({
              action: "pair",
              session,
              owner: name,
              token: String(fields.get("token") ?? "").trim(),
              tunnel,
              commands,
              files,
            });
          }}
        >
          {!accounts.length && (!botConfigured || failed) ? (
            <>
              <p>
                {gt("Set up one dedicated bot for this computer. Its token is stored encrypted.")}{" "}
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  onClick={() => void window.desktopBridge?.openExternal("https://t.me/BotFather")}
                >
                  @BotFather
                </Button>
              </p>
              <Input
                required
                type="password"
                autoComplete="off"
                name="token"
                aria-label={gt("Bot token")}
                placeholder={gt("Bot token")}
              />
              <label className="flex items-center gap-2">
                <Checkbox checked={tunnel} onCheckedChange={setTunnel} />
                {gt("Use local TunnelKeeper")}
              </label>
            </>
          ) : null}
          <label className="flex items-center gap-2">
            <Checkbox checked={commands} onCheckedChange={setCommands} />
            {gt("Allow replies and /run with approval required")}
          </label>
          <label className="flex items-center gap-2">
            <Checkbox checked={files} onCheckedChange={setFiles} />
            {gt("Forward attached screenshots and files up to 10 MB")}
          </label>
          <Button type="submit" disabled={!ready || busy}>
            {gt("Open Telegram")}
          </Button>
        </form>
      )}
      <p className="text-muted-foreground">
        {gt(
          "Each profile receives questions and results from all its own chats while the main window is open. Shared and unassigned chats are excluded.",
        )}
      </p>
    </div>
  );
}
