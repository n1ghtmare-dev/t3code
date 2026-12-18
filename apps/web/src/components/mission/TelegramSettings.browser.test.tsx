import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render, act } from "../../../test/render";
import { useUiStateStore } from "../../uiStateStore";
import { useRemote, configure } from "./telegramSession";
import { TelegramSettings } from "./TelegramSettings";

vi.mock(import("./telegramSession"), async (original) => ({
  ...(await original()),
  isMain: true,
  configure: vi.fn(),
}));

it("links the device profile and ignores a different sidebar filter", async () => {
  using stack = new DisposableStack();
  const ui = useUiStateStore.getState();
  const remote = useRemote.getState();
  stack.defer(() => {
    useUiStateStore.setState(ui, true);
    useRemote.setState(remote, true);
  });
  useUiStateStore.setState({ threadOwnerName: "Alex", sidebarOwnerFilter: "Sam" });
  const other = { id: "b", name: "@sam", owner: "Sam", commands: false, files: false };
  useRemote.setState({ ready: true, session: "test", accounts: [other] });
  await using screen = await render(<TelegramSettings />);
  expect(document.body.textContent).not.toContain("@sam");
  expect(document.querySelector('input[name="token"]')).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Open Telegram" }));
  expect(configure).toHaveBeenCalledWith(
    expect.objectContaining({ action: "pair", owner: "Alex", token: "" }),
  );
  await act(() =>
    useRemote.setState({
      pair: {
        url: "https://t.me/test",
        owner: "Alex",
        candidate: { ...other, id: "a", owner: "Alex", name: "@alex" },
      },
    }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(configure).toHaveBeenCalledWith({ action: "confirm", id: "a", session: "test" });
});
