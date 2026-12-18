import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { Columns2Icon, SaveIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { sanitizeThreadWorkspace } from "../../threadWorkspace.logic";
import { useThreadWorkspaceStore } from "../../threadWorkspaceStore";
import { useUiStateStore } from "../../uiStateStore";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const keys = Schema.Array(Schema.String);
const Workspace = Schema.Struct({
  name: Schema.String,
  tabs: keys,
  splits: keys,
  activeKey: Schema.NullOr(Schema.String),
  sidebarProjectScopeKeys: keys,
  sidebarMachineFilter: keys,
  sidebarOwnerFilter: Schema.NullOr(Schema.String),
  sidebarActivityFilter: Schema.NullOr(
    Schema.Literals(["working", "recent", "recent48", "recent72"]),
  ),
  projectExpandedById: Schema.Record(Schema.String, Schema.Boolean),
});
const Workspaces = Schema.Array(Workspace);

function snapshot(name: string): typeof Workspace.Type {
  const { tabs, splits, activeKey } = useThreadWorkspaceStore.getState();
  const {
    sidebarProjectScopeKeys,
    sidebarMachineFilter,
    sidebarOwnerFilter,
    sidebarActivityFilter,
    projectExpandedById,
  } = useUiStateStore.getState();
  return {
    name,
    tabs,
    splits,
    activeKey,
    sidebarProjectScopeKeys,
    sidebarMachineFilter,
    sidebarOwnerFilter,
    sidebarActivityFilter,
    projectExpandedById,
  };
}

export function SavedWorkspaces({
  available,
  open,
}: {
  available: ReadonlySet<string>;
  open: (key: string | null) => void;
}) {
  const gt = useGT();
  const [list, setList] = useLocalStorage<typeof Workspaces.Type, typeof Workspaces.Encoded>(
    "t3code:workspaces:v1",
    [],
    Workspaces,
  );
  const [name, setName] = useState("");
  const [remove, setRemove] = useState<string | null>(null);
  const save = (label: string) => {
    const next = snapshot(label);
    setList((previous) => [next, ...previous.filter((w) => w.name !== label)]);
    setName("");
  };
  function restore(w: typeof Workspace.Type) {
    const valid = (key: string) => available.has(key) && parseScopedThreadKey(key) !== null;
    const layout = sanitizeThreadWorkspace({
      tabs: w.tabs.filter(valid),
      splits: w.splits.filter(valid),
    });
    const activeKey =
      w.activeKey && valid(w.activeKey)
        ? w.activeKey
        : (layout.tabs.find((key) => !layout.splits.includes(key)) ?? layout.tabs[0] ?? null);
    useUiStateStore.setState({
      sidebarProjectScopeKeys: [...w.sidebarProjectScopeKeys],
      sidebarMachineFilter: [...w.sidebarMachineFilter],
      sidebarOwnerFilter: w.sidebarOwnerFilter,
      sidebarActivityFilter: w.sidebarActivityFilter,
      projectExpandedById: { ...w.projectExpandedById },
    });
    useThreadWorkspaceStore.setState({
      ...layout,
      activeKey,
      splits: layout.splits.filter((key) => key !== activeKey),
      draggingKey: null,
    });
    open(activeKey);
  }
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <p className="text-sm text-muted-foreground">
        {gt("Save this window’s tabs, splits, projects and filters on this device.")}
      </p>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) save(name.trim());
        }}
      >
        <Input
          aria-label={gt("Workspace name")}
          placeholder={gt("Workspace name")}
          value={name}
          maxLength={70}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" disabled={!name.trim()}>
          <SaveIcon />
          {list.some((w) => w.name === name.trim()) ? gt("Replace") : gt("Save")}
        </Button>
      </form>
      {list.map((w) => (
        <div key={w.name} className="flex items-center gap-2 rounded-xl border bg-background p-2">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-left hover:bg-accent"
            onClick={() => restore(w)}
          >
            <Columns2Icon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{w.name}</span>
              <span className="text-xs text-muted-foreground">
                {gt("Tabs")} · {w.tabs.length}　{gt("Splits")} · {w.splits.length}
              </span>
            </span>
          </button>
          {remove === w.name ? (
            <>
              <Button size="compact" variant="ghost" onClick={() => setRemove(null)}>
                {gt("Cancel")}
              </Button>
              <Button
                size="compact"
                variant="destructive"
                onClick={() => {
                  setList((prev) => prev.filter((item) => item.name !== w.name));
                  setRemove(null);
                }}
              >
                {gt("Delete")}
              </Button>
            </>
          ) : (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt("Replace")}
                title={gt("Replace")}
                onClick={() => setName(w.name)}
              >
                <SaveIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt("Delete")}
                onClick={() => setRemove(w.name)}
              >
                <Trash2Icon />
              </Button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
