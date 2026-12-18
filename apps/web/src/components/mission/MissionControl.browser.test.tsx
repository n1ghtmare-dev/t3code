import appCss from "../../index.css?inline";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import { useQuietThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { MissionControl } from "./MissionControl";
import { MissionQuestion } from "./MissionQuestion";
import { RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useThreadWorkspaceStore } from "../../threadWorkspaceStore";
import { useEnvironmentScope } from "../../state/session";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";

vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/session", { spy: true });
vi.mock("../../state/use-orchestration-command", { spy: true });

describe("Mission Control", () => {
  it("submits a choice and free text to the exact environment and request", async () => {
    const shell = makeThreadFixture();
    const thread = scopeThreadRef(shell.environmentId, shell.id);
    const requestId = RuntimeRequestId.make("pending");
    const respond = vi.fn().mockResolvedValue({ _tag: "Success" });
    vi.mocked(useEnvironmentScope).mockReturnValue(true);
    vi.mocked(useOrchestrationCommand).mockReturnValue(respond);
    await using screen = await render(
      <MissionQuestion
        thread={thread}
        request={{
          requestId,
          responseCapability: "live",
          dismissible: false,
          createdAt: shell.createdAt,
          questions: [
            {
              id: "platform",
              header: "Target",
              question: "Which platform?",
              multiSelect: false,
              allowCustomAnswer: false,
              options: [{ label: "Desktop", value: "pc", description: "" }],
            },
            {
              id: "name",
              header: "Name",
              question: "Project name",
              multiSelect: false,
              options: [],
            },
          ],
        }}
      />,
    );
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Project name" }), "Music");
    await userEvent.click(send);
    expect(respond).toHaveBeenCalledWith({
      environmentId: shell.environmentId,
      input: { threadId: shell.id, requestId, answers: { platform: "pc", name: "Music" } },
    });
  });
  it("shows a pending thread, switches to the queue and restores saved filters", async () => {
    using stack = new DisposableStack();
    const before = useUiStateStore.getState();
    stack.defer(() => useUiStateStore.setState(before, true));
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const storageKey = "t3code:workspaces:v1";
    stack.defer(() => localStorage.removeItem(storageKey));
    const task = {
      ...makeThreadFixture(),
      title: "Build the music player",
      hasPendingUserInput: true,
    };
    const workspace = useThreadWorkspaceStore.getState();
    stack.defer(() => useThreadWorkspaceStore.setState(workspace, true));
    const second = { ...task, id: ThreadId.make("other"), hasPendingUserInput: false };
    vi.mocked(useQuietThreadShells).mockReturnValue([task, second]);
    const primary = scopedThreadKey(scopeThreadRef(task.environmentId, task.id));
    const split = scopedThreadKey(scopeThreadRef(second.environmentId, second.id));
    useThreadWorkspaceStore.setState({
      tabs: [primary, split, "missing"],
      splits: [split],
      activeKey: primary,
    });
    useUiStateStore.setState({ sidebarActivityFilter: "working", sidebarOwnerFilter: null });
    await using screen = await render(<MissionControl />);
    await userEvent.click(screen.getByRole("button", { name: "Mission Control" }));
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText(task.title)).toBeVisible();
    await dialog.getByRole("button", { name: /Waiting for me.*1/ }).click();
    await expect.element(dialog.getByText("Open the thread to review this request.")).toBeVisible();
    await dialog.getByRole("button", { name: "Workspaces" }).click();
    await dialog.getByRole("textbox", { name: "Workspace name" }).fill("Mobile");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    useUiStateStore.getState().setSidebarActivityFilter("recent");
    useThreadWorkspaceStore.setState({ tabs: [], splits: [], activeKey: null });
    await dialog.getByText("Mobile").click();
    expect(useUiStateStore.getState().sidebarActivityFilter).toBe("working");
    expect(useThreadWorkspaceStore.getState()).toMatchObject({
      tabs: [primary, split],
      splits: [split],
      activeKey: primary,
    });
  });
});
