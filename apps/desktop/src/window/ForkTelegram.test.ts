import { describe, it, expect } from "vite-plus/test";
import { createTelegramBridge } from "./ForkTelegram.ts";

const session = "active";
const pair = {
  action: "pair",
  session,
  owner: "Alex",
  token: "123:" + "x".repeat(32),
  tunnel: false,
  commands: true,
  files: true,
} as const;
const update = (
  id: number,
  chatId: number,
  text: string,
  sender = chatId,
  date = 1002,
  type = "private",
) => ({
  update_id: id,
  message: {
    date,
    text,
    from: { id: sender, is_bot: false, username: "user" + chatId },
    chat: { id: chatId, type },
    reply_to_message: { message_id: 4 },
  },
});
function setup(initial: string | null = null) {
  let stored: string | null = initial;
  let nonce = 0;
  let time = 1000000;
  const queue: ReturnType<typeof update>[] = [];
  const sent: number[] = [];
  const bridge = createTelegramBridge(
    async () => async (url, init) => {
      if (url.endsWith("/getMe"))
        return Response.json({ ok: true, result: { username: "test_bot" } });
      if (url.endsWith("/getUpdates")) return Response.json({ ok: true, result: queue.splice(0) });
      if (init.body instanceof FormData) {
        expect(init.body.get("document")).toBeInstanceOf(Blob);
        sent.push(Number(init.body.get("chat_id")));
      } else sent.push(JSON.parse(String(init.body)).chat_id);
      return Response.json({ ok: true, result: { message_id: 42 } });
    },
    {
      nonce: () => String(++nonce),
      read: () => stored,
      write: (value) => {
        stored = value;
      },
    },
  );
  const invoke = (command: Parameters<typeof bridge.invoke>[0]) =>
    bridge.invoke(command, () => time);
  const poll = () => invoke({ action: "poll", session });
  const link = async (owner: string, chatId: number) => {
    const result = await invoke({ ...pair, owner });
    const code = new URL(result.url!).searchParams.get("start");
    queue.push(update(nonce * 10, chatId, "/start " + code));
    const { candidate } = await poll();
    expect(candidate?.owner).toBe(owner);
    return invoke({ action: "confirm", session, id: candidate!.id });
  };
  return {
    invoke,
    poll,
    link,
    queue,
    sent,
    expire: () => {
      time += 300001;
    },
  };
}
describe("Telegram profile linking", () => {
  it("uses a preconfigured bot on first pairing and after cancellation without disclosing its token", async () => {
    const { invoke } = setup(JSON.stringify({ token: pair.token, tunnel: true, links: [] }));
    expect(await invoke({ action: "open", session })).toEqual({
      ok: true,
      accounts: [],
      botConfigured: true,
    });
    const request = { ...pair, token: "" };
    expect(await invoke(request)).toEqual({ ok: true, url: "https://t.me/test_bot?start=1" });
    await invoke({ action: "cancel", session });
    expect(await invoke(request)).toEqual({ ok: true, url: "https://t.me/test_bot?start=3" });
  });
  it("requires a fresh private start link and local confirmation", async () => {
    const { invoke, queue, poll, expire } = setup();
    await invoke({ action: "open", session });
    expect(await invoke(pair)).toEqual({ ok: true, url: "https://t.me/test_bot?start=1" });
    queue.push(
      update(1, 42, "/start wrong"),
      update(2, 42, "/start 1", 99),
      update(3, 42, "/start 1", 42, 1002, "group"),
      update(4, 42, "/start 1", 42, 650),
    );
    expect(await poll()).toEqual({ ok: true, messages: [] });
    queue.push(update(5, 42, "/start 1"), update(6, 99, "/start 1"), update(7, 42, "/run 1 test"));
    expect(await poll()).toMatchObject({ candidate: { name: "@user42 (42)" }, messages: [] });
    expire();
    expect(await invoke({ action: "confirm", session, id: "2" })).toEqual({ ok: false });
  });
  it("isolates incoming commands, outgoing messages and files across restored accounts", async () => {
    const { invoke, queue, poll, link, sent } = setup();
    await invoke({ action: "open", session });
    await link("Alex", 42);
    const { accounts } = await link("Sam", 99);
    expect(accounts).toHaveLength(2);
    expect(await invoke({ action: "open", session })).toEqual({
      ok: true,
      accounts,
      botConfigured: true,
    });
    queue.push(
      update(9, 42, "/run stale", 42, 1000),
      update(10, 42, "/status"),
      update(10, 42, "duplicate"),
      update(11, 99, "/chats"),
      update(12, 101, "/status"),
      update(13, 42, "/status", 99),
    );
    expect(await poll()).toEqual({
      ok: true,
      messages: [
        { id: "2", text: "/status", replyTo: 4 },
        { id: "4", text: "/chats", replyTo: 4 },
      ],
    });
    await invoke({ action: "send", id: "4", session, text: "hello" });
    await invoke({
      action: "file",
      id: "2",
      session,
      name: "result.png",
      bytes: new Uint8Array([0]),
    });
    expect(sent).toEqual([99, 42]);
    expect(await link("Another", 42)).toEqual({ ok: false });
    await invoke({ action: "remove", session, id: "2" });
    expect(await invoke({ action: "send", session, id: "2", text: "stale" })).toEqual({
      ok: false,
    });
    expect(await invoke({ action: "open", session })).toMatchObject({
      accounts: [{ owner: "Sam" }],
    });
    expect(await invoke({ action: "poll", session: "stale" })).toEqual({ ok: false });
  });
  it("does not return credentials on network failure", async () => {
    const bridge = createTelegramBridge(
      async () => async (url) => {
        throw new Error(url);
      },
      { read: () => null, write: () => {}, nonce: () => "test" },
    );
    await bridge.invoke({ action: "open", session }, () => 0);
    expect(await bridge.invoke(pair, () => 0)).toEqual({ ok: false });
  });
});
