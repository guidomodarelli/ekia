/** Runs the shortcuts of an open document. What a page cannot do now is left out, and those keys stay with the browser. */
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import {
  keysFrom,
  keysOf,
  onKeysChange,
  readKeys,
  savedKeys,
  type Shortcut,
  type ShortcutKeys,
} from "./shortcut-keys.ts";

/** The keys of now. They change on every screen when the person changes them. */
export function useShortcutKeys(): ShortcutKeys {
  return keysFrom(useSyncExternalStore(onKeysChange, savedKeys));
}

const isWriting = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches("input, textarea, select, [contenteditable]"));

/**
 * @param actions what each shortcut does now. One without an action does nothing.
 * @param inDialog whether they belong to the open dialog: the ones of the page rest while there is one.
 */
export function useShortcuts(actions: Partial<Record<Shortcut, (() => void) | undefined>>, inDialog = false): void {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const pressed = keysOf(event);
    const keys = readKeys();
    const shortcut = (Object.keys(actions) as Shortcut[]).find((id) => actions[id] && keys[id] === pressed);
    if (!shortcut) return;
    if (inDialog !== !!document.querySelector("[data-modal-open]")) return;
    // a menu has its own keys, and the arrows move through a text
    if (event.target instanceof Element && event.target.closest('[role="menu"], [role="listbox"]')) return;
    if (pressed.includes("Arrow") && isWriting(event.target)) return;
    event.preventDefault();
    actions[shortcut]?.();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);
}
