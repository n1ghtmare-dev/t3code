import {
  ForkTelegramAccount,
  type ForkTelegramCommand,
  type ForkTelegramResult,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

type Command = typeof ForkTelegramCommand.Type;
type Result = typeof ForkTelegramResult.Type;
type Account = typeof ForkTelegramAccount.Type;
const Saved = Schema.Struct({
  token: Schema.String,
  tunnel: Schema.Boolean,
  links: Schema.Array(Schema.Struct({ account: ForkTelegramAccount, chatId: Schema.Int })),
});
const decodeSaved = Schema.decodeUnknownSync(Schema.fromJsonString(Saved));
const decodeResponse = Schema.decodeUnknownSync(
  Schema.Struct({ ok: Schema.Literal(true), result: Schema.Unknown }),
);
const decodeBot = Schema.decodeUnknownSync(
  Schema.Struct({ username: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_]+$/)) }),
);
const decodeMessage = Schema.decodeUnknownSync(Schema.Struct({ message_id: Schema.Int }));
const decodeUpdates = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      update_id: Schema.Int,
      message: Schema.optional(
        Schema.Struct({
          chat: Schema.Struct({ id: Schema.Int, type: Schema.String }),
          from: Schema.optional(
            Schema.Struct({
              id: Schema.Int,
              is_bot: Schema.Boolean,
              first_name: Schema.optional(Schema.String),
              username: Schema.optional(Schema.String),
            }),
          ),
          text: Schema.optional(Schema.String),
          date: Schema.Int,
          reply_to_message: Schema.optional(Schema.Struct({ message_id: Schema.Int })),
        }),
      ),
    }),
  ),
);
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
interface Vault {
  read: () => string | null;
  write: (value: string | null) => void;
  nonce: () => string;
}

export function createTelegramBridge(prepare: (tunnel: boolean) => Promise<Fetcher>, vault: Vault) {
  function start(session: string, now: number, saved?: typeof Saved.Type) {
    return {
      session,
      abort: new AbortController(),
      since: Math.floor(now / 1000),
      offset: 0,
      config: saved ?? { token: "", tunnel: false, links: [] },
      pair: null as null | { account: Account; nonce: string; until: number; chatId?: number },
      fetcher: undefined as Promise<Fetcher> | undefined,
    };
  }
  let current: ReturnType<typeof start> | null = null;
  function stop() {
    current?.abort.abort();
    current = null;
  }
  async function invoke(command: Command, now: () => number): Promise<Result> {
    try {
      if (command.action === "open") {
        stop();
        const raw = vault.read();
        current = start(command.session, now(), raw === null ? undefined : decodeSaved(raw));
        return {
          ok: true,
          accounts: current.config.links.map((l) => l.account),
          ...(raw !== null ? { botConfigured: true } : {}),
        };
      }
      const active = current;
      if (!active || active.session !== command.session) return { ok: false };
      const accounts = () => active.config.links.map((l) => l.account);
      const save = (links: (typeof Saved.Type)["links"]) => {
        const next = { ...active.config, links };
        vault.write(links.length ? JSON.stringify(next) : null);
        active.config = next;
        active.pair = null;
        if (!links.length) {
          active.abort.abort();
          current = start(command.session, now());
        }
        return { ok: true, accounts: accounts() };
      };
      const call = async (method: string, body: FormData | Record<string, unknown>) => {
        const { token, tunnel } = active.config;
        if (!/^\d+:[\w-]{25,}$/.test(token)) throw new Error("Missing bot");
        const request = await (active.fetcher ??= prepare(tunnel));
        const response = await request("https://api.telegram.org/bot" + token + "/" + method, {
          method: "POST",
          redirect: "error",
          credentials: "omit",
          signal: AbortSignal.any([active.abort.signal, AbortSignal.timeout(35000)]),
          ...(body instanceof FormData
            ? { body }
            : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
        });
        if (!response.ok || active !== current) throw new Error("Telegram unavailable");
        return decodeResponse(await response.json()).result;
      };
      if (command.action === "pair") {
        if (!command.owner.trim() || accounts().some((a) => a.owner === command.owner))
          return { ok: false };
        if (!active.config.links.length && command.token) {
          active.config = { token: command.token, tunnel: command.tunnel, links: [] };
          active.fetcher = undefined;
        }
        const bot = decodeBot(await call("getMe", {}));
        if (active !== current) return { ok: false };
        const nonce = vault.nonce();
        active.pair = {
          account: {
            id: vault.nonce(),
            owner: command.owner,
            name: "",
            commands: command.commands,
            files: command.files,
          },
          nonce,
          until: now() + 300000,
        };
        return { ok: true, url: "https://t.me/" + bot.username + "?start=" + nonce };
      }
      if (command.action === "cancel") {
        active.pair = null;
        if (!active.config.links.length) {
          const raw = vault.read();
          stop();
          current = start(command.session, now(), raw === null ? undefined : decodeSaved(raw));
        }
        return { ok: true };
      }
      if (command.action === "confirm") {
        const pair = active.pair;
        if (
          !pair?.chatId ||
          pair.account.id !== command.id ||
          now() >= pair.until ||
          active.config.links.some(
            (l) => l.chatId === pair.chatId || l.account.owner === pair.account.owner,
          )
        )
          return { ok: false };
        return save([
          ...active.config.links,
          { account: { ...pair.account, linkedAt: now() }, chatId: pair.chatId },
        ]);
      }
      if (command.action === "remove") {
        return save(active.config.links.filter((l) => l.account.id !== command.id));
      }
      if (command.action === "poll") {
        const updates = decodeUpdates(
          await call("getUpdates", {
            offset: active.offset,
            timeout: 22,
            allowed_updates: ["message"],
          }),
        );
        if (active !== current) return { ok: false };
        const messages = updates.flatMap(({ update_id, message }) => {
          if (update_id < active.offset) return [];
          active.offset = update_id + 1;
          if (
            !message?.text ||
            message.from?.is_bot !== false ||
            message.chat.type !== "private" ||
            message.chat.id <= 0 ||
            message.from.id !== message.chat.id ||
            message.date < active.since ||
            message.date < Math.floor(now() / 1000) - 120
          )
            return [];
          const link = active.config.links.find((l) => l.chatId === message.chat.id);
          const pair = active.pair;
          if (message.text.startsWith("/start ")) {
            if (
              pair &&
              !pair.chatId &&
              now() < pair.until &&
              message.text === "/start " + pair.nonce
            ) {
              const user = message.from;
              pair.chatId = user.id;
              pair.account = {
                ...pair.account,
                name:
                  (user.username ? "@" + user.username : (user.first_name ?? "Telegram")) +
                  " (" +
                  user.id +
                  ")",
              };
            }
            return [];
          }
          // Telegram timestamps have second precision. The first second may contain a
          // command already consumed before the last window closed.
          if (
            !link ||
            message.date <= active.since ||
            message.date * 1000 < (link.account.linkedAt ?? 0)
          )
            return [];
          return [
            {
              id: link.account.id,
              text: message.text,
              replyTo: message.reply_to_message?.message_id ?? null,
            },
          ];
        });
        const expired = active.pair !== null && now() >= active.pair.until;
        return {
          ok: true,
          messages,
          ...(expired
            ? { expired: true }
            : active.pair?.chatId
              ? { candidate: active.pair.account }
              : {}),
        };
      }
      if (command.action !== "file" && command.action !== "send") return { ok: false };
      const link = active.config.links.find((l) => l.account.id === command.id);
      if (!link) return { ok: false };
      if (command.action === "file") {
        if (!link.account.files || command.bytes.byteLength > 10 * 1024 * 1024)
          return { ok: false };
        const body = new FormData();
        body.set("chat_id", String(link.chatId));
        body.set(
          "document",
          new Blob([new Uint8Array(command.bytes)]),
          command.name.replace(/[\\/\r\n]/g, "_"),
        );
        await call("sendDocument", body);
        return { ok: true };
      }
      const sent = await call("sendMessage", {
        chat_id: link.chatId,
        text: command.text.slice(0, 4000),
        link_preview_options: { is_disabled: true },
      });
      return { ok: true, messageId: decodeMessage(sent).message_id };
    } catch {
      // Fetch exceptions can contain the bot token in the URL. Never cross IPC with them.
      return { ok: false };
    }
  }
  return { invoke, stop };
}
