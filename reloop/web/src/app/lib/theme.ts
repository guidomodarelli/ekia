/**
 * The classic head script runs before React and before the first paint. The root
 * element holds the active scheme even when this browser blocks local storage.
 * @module theme
 */
import { readPreference, savePreference } from "../routes/lite/lite-storage.ts";

const THEME_KEY = "reloop_theme";
const THEME_CHANGED = "reloop-theme-changed";

/** The document's theme, independent of dark players or other nested surfaces. */
export const isDark = () => document.documentElement.classList.contains("dark");

function applyTheme(dark: boolean) {
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  window.dispatchEvent(new Event(THEME_CHANGED));
}

/** Restore the explicit preference before rendering, defaulting to dark on a first visit. */
export function restoreTheme() {
  applyTheme(readPreference(THEME_KEY) !== "light");
}

/** Follow theme changes from another tab, including resetting preferences. */
export function syncTheme(event: StorageEvent) {
  if (event.key === THEME_KEY || event.key === null) restoreTheme();
}

/** Update the current page immediately. Other tabs receive a native storage event. */
export function chooseDark(dark: boolean) {
  applyTheme(dark);
  savePreference(THEME_KEY, dark ? "dark" : "light");
}

/** Subscribe a mounted control to the scheme already applied by the head script. */
export function onThemeChange(notify: () => void) {
  window.addEventListener(THEME_CHANGED, notify);
  return () => window.removeEventListener(THEME_CHANGED, notify);
}
