import { afterEach, describe, expect, it, vi } from "vite-plus/test";

// The real setTheme also repaints the document, which unit tests have no DOM for.
vi.mock("./hooks/useTheme", () => ({
  setTheme: (theme: string) => {
    window.localStorage.setItem("t3code:theme", theme);
    return true;
  },
}));

import { seedForkDefaultTheme } from "./forkDefaultTheme";
import { getCustomThemes, invalidateCustomThemes } from "./themePalette";

function stubStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    },
  });
  invalidateCustomThemes();
  return values;
}

afterEach(() => {
  vi.unstubAllGlobals();
  invalidateCustomThemes();
});

describe("seedForkDefaultTheme", () => {
  it("installs and selects T3 Clawd when no theme was ever picked", () => {
    const values = stubStorage();
    seedForkDefaultTheme();
    expect(values.get("t3code:theme")).toBe("t3-clawd");
    invalidateCustomThemes();
    const clawd = getCustomThemes().find((theme) => theme.id === "t3-clawd");
    expect(clawd).toMatchObject({ label: "T3 Clawd", appearance: "dark" });
    expect(clawd?.css?.length).toBeGreaterThan(0);
  });

  it("keeps a theme someone already picked", () => {
    const values = stubStorage({ "t3code:theme": "system" });
    seedForkDefaultTheme();
    expect(values.get("t3code:theme")).toBe("system");
    expect(getCustomThemes()).toEqual([]);
  });

  it("runs once, so a later switch back to the system theme stays", () => {
    const values = stubStorage();
    seedForkDefaultTheme();
    values.delete("t3code:theme");
    seedForkDefaultTheme();
    expect(values.has("t3code:theme")).toBe(false);
  });

  it("matches the app's translated labels, not only English ones", () => {
    stubStorage();
    seedForkDefaultTheme();
    invalidateCustomThemes();
    const css = getCustomThemes().find((theme) => theme.id === "t3-clawd")?.css ?? "";
    expect(css).toContain('[aria-label="Главная T3 Code"]');
    expect(css).toContain('[aria-label="Разобрать тред"]');
  });

  it("updates an installed copy that is out of date", () => {
    const values = stubStorage({
      "t3code:fork-default-theme:v1": "1",
      "t3code:theme": "t3-clawd",
      "t3code:themes:v1": JSON.stringify([
        { id: "t3-clawd", label: "T3 Clawd", appearance: "dark", colors: {}, css: "a{}" },
      ]),
    });
    seedForkDefaultTheme();
    invalidateCustomThemes();
    expect(getCustomThemes().find((theme) => theme.id === "t3-clawd")?.css).toContain("Clawd");
    expect(values.get("t3code:theme")).toBe("t3-clawd");
  });
});
