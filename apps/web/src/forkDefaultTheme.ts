import { setTheme } from "./hooks/useTheme";
import {
  getCustomThemes,
  installCustomTheme,
  parseThemeFile,
  updateCustomTheme,
} from "./themePalette";
// T3 Clawd by rohit3a (MIT, see themes/t3-clawd.LICENSE): https://github.com/rohit3a/t3-clawd
import clawdThemeFile from "./themes/t3-clawd.json";

const THEME_STORAGE_KEY = "t3code:theme";
const SEEDED_STORAGE_KEY = "t3code:fork-default-theme:v1";

/**
 * The fork starts in T3 Clawd. It is installed as an added theme, as Settings -> Appearance ->
 * Add a theme would, and selected once, only for someone who never picked a theme. Later
 * choices, including switching back to the system theme or removing T3 Clawd, stay.
 */
export function seedForkDefaultTheme(): void {
  if (typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    // An installed copy follows the bundled file, so fixes to it reach everyone who has it.
    const bundled = parseThemeFile(clawdThemeFile);
    const installed = getCustomThemes().find((theme) => theme.id === bundled.id);
    if (installed && installed.css !== bundled.css) updateCustomTheme(bundled);
    if (storage.getItem(SEEDED_STORAGE_KEY) !== null) return;
    storage.setItem(SEEDED_STORAGE_KEY, "1");
    if (storage.getItem(THEME_STORAGE_KEY) !== null) return;
    if (!installed) installCustomTheme(bundled);
    // Through the theme store, as picking it in Settings does, so the open window repaints too.
    setTheme(bundled.id);
  } catch (error) {
    // The app still starts in the system theme.
    console.error("Could not set the fork's default theme", error);
  }
}
