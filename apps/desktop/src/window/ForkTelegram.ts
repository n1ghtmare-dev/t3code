import type { ForkTelegramCommand, ForkTelegramResult } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

type Command = typeof ForkTelegramCommand.Type;
type Result = typeof ForkTelegramResult.Type;
const Updates = Schema.Array(
  Schema.Struct({
    update_id: Schema.Int,
    message: Schema.optional(
      Schema.Struct({
        chat: Schema.Struct({ id: Schema.Int, type: Schema.String }),
        from: Schema.optional(Schema.Struct({ id: Schema.Int, is_bot: Schema.Boolean })),
        text: Schema.optional(Schema.String),
        date: Schema.Int,
        reply_to_message: Schema.optional(Schema.Struct({ message_id: Schema.Int })),
      }),
    ),
  }),
);
const ResponseBody = Schema.Struct({ ok: Schema.Literal(true), result: Schema.Unknown });
const decodeResponse = Schema.decodeUnknownSync(ResponseBody);
const decodeUpdates = Schema.decodeUnknownSync(Updates);
const decodeChat = Schema.decodeUnknownSync(Schema.Struct({ id: Schema.Int, type: Schema.String }));
const decodeMessage = Schema.decodeUnknownSync(Schema.Struct({ message_id: Schema.Int }));
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export function createTelegramBridge(prepare: (tunnel: boolean) => Promise<Fetcher>) {
  let current: {
    session: string;
    abort: AbortController;
    call: (method: string, body: FormData | Record<string, unknown>) => Promise<unknown>;
    chatId: number;
    offset: number;
    since: number;
  } | null = null;
  function stop() {
    current?.abort.abort();
    current = null;
  }
  async function invoke(command: Command, now: () => number): Promise<Result> {
    try {
      if (command.action === "connect") {
        if (!/^\d+:[\w-]{25,}$/.test(command.token) || !/^\d+$/.test(command.chatId))
          return { ok: false };
        const chatId = Number(command.chatId);
        if (!Number.isSafeInteger(chatId) || chatId <= 0) return { ok: false };
        stop();
        const abort = new AbortController();
        const fetcher = prepare(command.tunnel);
        async function call(method: string, body: FormData | Record<string, unknown>) {
          const request = await fetcher;
          const response = await request(
            "https://api.telegram.org/bot" + commandToken + "/" + method,
            {
              method: "POST",
              redirect: "error",
              credentials: "omit",
              signal: AbortSignal.any([abort.signal, AbortSignal.timeout(35000)]),
              ...(body instanceof FormData
                ? { body }
                : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
            },
          );
          if (!response.ok) throw new Error("Telegram unavailable");
          return decodeResponse(await response.json()).result;
        }
        const commandToken = command.token;
        const session = {
          session: command.session,
          abort,
          chatId,
          call,
          offset: 0,
          since: Math.floor(now() / 1000) + 1,
        };
        current = session;
        const chat = decodeChat(await call("getChat", { chat_id: chatId }));
        if (chat.type !== "private" || chat.id !== chatId) throw new Error("Private chat required");
        // Drop the backlog on each explicit link, including after switching threads.
        const backlog = decodeUpdates(
          await call("getUpdates", {
            offset: -1,
            limit: 1,
            timeout: 0,
            allowed_updates: ["message"],
          }),
        );
        session.offset = (backlog.at(-1)?.update_id ?? -1) + 1;
        return { ok: current === session };
      }
      const active = current;
      if (!active || active.session !== command.session) return { ok: false };
      if (command.action === "disconnect") {
        stop();
        return { ok: true };
      }
      if (command.action === "poll") {
        const updates = decodeUpdates(
          await active.call("getUpdates", {
            offset: active.offset,
            timeout: 22,
            allowed_updates: ["message"],
          }),
        );
        if (current !== active) return { ok: false };
        const messages = updates.flatMap(({ update_id, message }) => {
          if (update_id < active.offset) return [];
          active.offset = update_id + 1;
          if (
            !message?.text ||
            message.from?.is_bot !== false ||
            message.chat.type !== "private" ||
            message.chat.id !== active.chatId ||
            message.from.id !== active.chatId ||
            message.date < active.since ||
            message.date < Math.floor(now() / 1000) - 120
          )
            return [];
          return [{ text: message.text, replyTo: message.reply_to_message?.message_id ?? null }];
        });
        return { ok: true, messages };
      }
      if (command.action === "file") {
        if (command.bytes.byteLength > 10 * 1024 * 1024) return { ok: false };
        const body = new FormData();
        body.set("chat_id", String(active.chatId));
        body.set(
          "document",
          new Blob([new Uint8Array(command.bytes)]),
          command.name.replace(/[\\/\r\n]/g, "_"),
        );
        await active.call("sendDocument", body);
        return { ok: true };
      }
      if (command.action !== "send") return { ok: false };
      const sent = await active.call("sendMessage", {
        chat_id: active.chatId,
        text: command.text.slice(0, 4000),
        link_preview_options: { is_disabled: true },
      });
      return {
        ok: true,
        messageId: decodeMessage(sent).message_id,
      };
    } catch {
      // Fetch exceptions can contain the bot token in the URL. Never cross IPC with them.
      if (command.action === "connect" && current?.session === command.session) stop();
      return { ok: false };
    }
  }
  return { invoke, stop };
}
