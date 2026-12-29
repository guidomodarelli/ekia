/**
 * The shortcuts of an open document and the keys of each one. The keys a person can choose are only the ones no browser
 * or system uses and that write nothing: reloading, tabs, back and forward, menus and AltGr are never taken.
 */
import { readPreference, savePreference } from "../lib/preferences.ts";

/** Each shortcut and what it does, as the help says it. */
export const SHORTCUTS = {
  edit: "Editar lo elegido con Faro",
  versions: "Abrir las versiones",
  review: "Preparar una revisión",
  next: "Sugerencia siguiente",
  previous: "Sugerencia anterior",
} as const;
export type Shortcut = keyof typeof SHORTCUTS;
/** The keys of every shortcut, written «Alt+Shift+H». */
export type ShortcutKeys = Readonly<Record<Shortcut, string>>;

/** Apple keyboards: also the one of an iPad. */
export const IS_MAC = /mac os x/i.test(navigator.userAgent);

const PREFERENCE = "chat-shortcuts";
const CHANGED = "reloop:chat-shortcuts";
const ids = Object.keys(SHORTCUTS) as Shortcut[];

// Option with a letter writes on macOS, and Ctrl+Shift belongs to the browser everywhere else
const letters = (mac: boolean) => (mac ? "Ctrl+Shift+" : "Alt+Shift+");
const command = (mac: boolean) => (mac ? "Meta+K" : "Ctrl+K");

export const defaultKeys = (mac = IS_MAC): ShortcutKeys => ({
  edit: command(mac),
  versions: `${letters(mac)}H`,
  review: `${letters(mac)}R`,
  next: "Alt+ArrowDown",
  previous: "Alt+ArrowUp",
});

/** The keys of a press, or "" for one that cannot be a shortcut (a modifier alone, a repeated key, a word half written). */
export function keysOf(event: KeyboardEvent): string {
  if (event.repeat || event.isComposing || event.getModifierState("AltGraph")) return "";
  const letter = /^[a-z]$/i.test(event.key) ? event.key : /^Key([A-Z])$/.exec(event.code)?.[1];
  const key = letter?.toUpperCase() ?? event.key;
  if (["Control", "Alt", "Shift", "Meta"].includes(key)) return "";
  const held = [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta"];
  return [...held.filter(Boolean), key].join("+");
}

const isFree = (keys: string, mac: boolean) =>
  keys === command(mac) ||
  /^Alt\+(Shift\+)?Arrow(Up|Down)$/.test(keys) ||
  (keys.startsWith(letters(mac)) && /^[A-Z]$/.test(keys.slice(letters(mac).length)));

/** Why a shortcut cannot use those keys, for the person, or "" when it can. */
export function refusalOf(shortcut: Shortcut, keys: string, current: ShortcutKeys, mac = IS_MAC): string {
  if (!isFree(keys, mac))
    return `Usá ${labelOf(`${letters(mac)}una letra`, mac)}, ${labelOf("Alt+ArrowUp", mac)} o ${labelOf("Alt+ArrowDown", mac)}. Las demás son del navegador, del sistema o escriben.`;
  const other = ids.find((id) => id !== shortcut && current[id] === keys);
  return other ? `Ya abre «${SHORTCUTS[other]}». Elegí otras teclas.` : "";
}

/** The keys of what was saved ({@link savedKeys}), or the usual ones. */
export function keysFrom(saved: string | null, mac = IS_MAC): ShortcutKeys {
  const usual = defaultKeys(mac);
  if (!saved) return usual;
  try {
    const chosen: unknown = JSON.parse(saved);
    const keys = { ...usual, ...(chosen as Partial<ShortcutKeys> | null) };
    const valid = ids.every((id) => typeof keys[id] === "string" && !refusalOf(id, keys[id], keys, mac));
    if (valid) return keys;
    console.warn("shortcut-keys:keysFrom los atajos guardados no son válidos, se usan los de siempre");
  } catch (parseError) {
    console.warn("shortcut-keys:keysFrom los atajos guardados no son JSON, se usan los de siempre", parseError);
  }
  return usual;
}

export const readKeys = (mac = IS_MAC): ShortcutKeys => keysFrom(readPreference(PREFERENCE), mac);

/** Saves only what is not as usual, so nothing stays when the person goes back to it. */
export function saveKeys(keys: ShortcutKeys, mac = IS_MAC): void {
  const usual = defaultKeys(mac);
  const changed = ids.filter((id) => keys[id] !== usual[id]);
  savePreference(
    PREFERENCE,
    changed.length ? JSON.stringify(Object.fromEntries(changed.map((id) => [id, keys[id]]))) : null,
  );
  window.dispatchEvent(new Event(CHANGED));
}

/** Tells when they change, here or in another tab. */
export function onKeysChange(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
/** What was saved, as text: the same one while nothing changes. */
export const savedKeys = (): string | null => readPreference(PREFERENCE);

const MAC_NAMES: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘" };
const KEY_NAMES: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", Enter: "Enter" };

/** The keys as they are printed on the keyboard. */
export function labelOf(keys: string, mac = IS_MAC): string {
  const names = keys.split("+").map((key) => (mac && MAC_NAMES[key]) || KEY_NAMES[key] || key);
  return names.join(mac ? "" : " + ");
}
/** The same for `aria-keyshortcuts`, which calls Ctrl by its whole name. */
export const ariaKeysOf = (keys: string): string => keys.replace("Ctrl", "Control");
