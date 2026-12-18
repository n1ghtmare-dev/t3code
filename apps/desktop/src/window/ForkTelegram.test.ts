import { describe, it, expect } from "vite-plus/test";
import { createTelegramBridge } from "./ForkTelegram.ts";

const connect = {
  action: "connect",
  session: "active",
  chatId: "42",
  token: "123:" + "x".repeat(32),
  tunnel: false,
} as const;
const now = () => 1000000;
const poll = { action: "poll", session: connect.session } as const;
const update = (id: number, chatId = 42, sender = 42, date = 1002, type = "private") => ({
  update_id: id,
  message: {
    date,
    text: "/status",
    from: { id: sender, is_bot: false },
    chat: { id: chatId, type },
    reply_to_message: { message_id: 4 },
  },
});
describe("private Telegram bridge", () => {
  it("drops the backlog and rejects wrong senders, groups, old messages and duplicate updates", async () => {
    const offsets: number[] = [];
    const bridge = createTelegramBridge(async () => async (url, init) => {
      const body = JSON.parse(String(init.body));
      if (url.endsWith("/getChat"))
        return Response.json({ ok: true, result: { type: "private", id: 42 } });
      offsets.push(body.offset);
      return Response.json({
        ok: true,
        result:
          body.offset === -1
            ? [update(7)]
            : [
                update(7),
                update(8, 42, 99),
                update(9, 99),
                update(10, 42, 42, 1002, "group"),
                update(11, 42, 42, 500),
                update(12),
              ],
      });
    });
    expect(await bridge.invoke(connect, now)).toEqual({ ok: true });
    expect(await bridge.invoke(poll, now)).toEqual({
      ok: true,
      messages: [{ text: "/status", replyTo: 4 }],
    });
    expect(await bridge.invoke(poll, now)).toEqual({ ok: true, messages: [] });
    expect(offsets).toEqual([-1, 8, 13]);
    expect(await bridge.invoke({ ...poll, session: "stale" }, now)).toEqual({ ok: false });
    await bridge.invoke({ action: "disconnect", session: connect.session }, now);
    expect(await bridge.invoke(poll, now)).toEqual({ ok: false });
  });
  it("only sends files and text to the linked private chat", async () => {
    const bridge = createTelegramBridge(async () => async (url, init) => {
      if (url.endsWith("/sendDocument")) {
        if (!(init.body instanceof FormData)) throw new Error("expected multipart");
        expect(init.body.get("chat_id")).toBe("42");
        expect(init.body.get("document")).toBeInstanceOf(Blob);
        return Response.json({ ok: true, result: {} });
      }
      if (url.endsWith("/getUpdates")) return Response.json({ ok: true, result: [] });
      expect(JSON.parse(String(init.body)).chat_id).toBe(42);
      return Response.json({
        ok: true,
        result: url.endsWith("/getChat") ? { id: 42, type: "private" } : { message_id: 7 },
      });
    });
    await bridge.invoke(connect, now);
    expect(await bridge.invoke({ action: "send", session: "active", text: "hello" }, now)).toEqual({
      ok: true,
      messageId: 7,
    });
    expect(
      await bridge.invoke(
        { action: "file", session: "active", name: "result.png", bytes: new Uint8Array([0]) },
        now,
      ),
    ).toEqual({ ok: true });
  });
  it("does not return credentials on network failure", async () => {
    const bridge = createTelegramBridge(async () => async (url) => {
      throw new Error(url);
    });
    expect(await bridge.invoke(connect, now)).toEqual({ ok: false });
    expect(await bridge.invoke(poll, now)).toEqual({ ok: false });
  });
});
