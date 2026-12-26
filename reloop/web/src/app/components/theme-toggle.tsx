/**
 * One tap from any navigation bar. The icon and name describe the next theme.
 * @module theme-toggle
 */
import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { IconButton } from "../../ui/button.tsx";
import { chooseDark, isDark, onThemeChange } from "../lib/theme.ts";

/** Follows the root scheme, including changes made in another tab. */
export function ThemeToggle() {
  const dark = useSyncExternalStore(onThemeChange, isDark);
  return (
    <IconButton
      label={dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      icon={dark ? <Sun /> : <Moon />}
      className="shrink-0"
      tooltipSide="bottom"
      onClick={() => chooseDark(!dark)}
    />
  );
}
