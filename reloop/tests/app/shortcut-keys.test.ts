/** Which keys a shortcut can use on each system, and what a press means. */
import { beforeEach, describe, expect, it } from "vitest";
import {
  defaultKeys,
  keysOf,
  labelOf,
  readKeys,
  refusalOf,
  saveKeys,
  SHORTCUTS,
  type Shortcut,
} from "../../web/src/app/shortcuts/shortcut-keys.ts";

const press = (key: string, more: KeyboardEventInit = {}) => new KeyboardEvent("keydown", { key, ...more });
const IDS = Object.keys(SHORTCUTS) as Shortcut[];

describe("the keys of a shortcut", () => {
  beforeEach(() => localStorage.clear());

  it.each([true, false])("starts with keys that are free and different (mac: %s)", (mac) => {
    const keys = defaultKeys(mac);
    expect(new Set(Object.values(keys)).size).toBe(IDS.length);
    for (const id of IDS) expect(refusalOf(id, keys[id], keys, mac)).toBe("");
  });

  it("reads a press the same way it is saved, and nothing while a word is being composed", () => {
    expect(keysOf(press("k", { ctrlKey: true }))).toBe("Ctrl+K");
    expect(keysOf(press("K", { metaKey: true }))).toBe("Meta+K");
    expect(keysOf(press("H", { altKey: true, shiftKey: true }))).toBe("Alt+Shift+H");
    expect(keysOf(press("ArrowUp", { altKey: true }))).toBe("Alt+ArrowUp");
    // Option on macOS writes another character
    expect(keysOf(press("Ó", { altKey: true, shiftKey: true, code: "KeyH" }))).toBe("Alt+Shift+H");
    expect(keysOf(press("k", { ctrlKey: true, repeat: true }))).toBe("");
    expect(keysOf(press("k", { ctrlKey: true, isComposing: true }))).toBe("");
    expect(keysOf(press("Shift", { shiftKey: true }))).toBe("");
    expect(keysOf(press("@", { ctrlKey: true, altKey: true, modifierAltGraph: true }))).toBe("");
  });

  it.each([
    ["Ctrl+R", false],
    ["Ctrl+Shift+R", false],
    ["Meta+R", true],
    ["Meta+Shift+R", true],
    ["Ctrl+W", false],
    ["Ctrl+Shift+H", false],
    ["Alt+ArrowLeft", false],
    ["Alt+ArrowRight", true],
    ["Alt+F", false],
    ["Alt+Shift+H", true],
    ["Ctrl+Alt+Q", false],
    ["H", false],
    ["Shift+H", false],
    ["Ctrl+Z", false],
    ["F5", false],
    ["Ctrl+K", true],
    ["Meta+K", false],
  ])("does not take %s from the browser, the system or the text (mac: %s)", (keys, mac) => {
    expect(refusalOf("versions", keys, defaultKeys(mac), mac)).toMatch(/^Usá /);
  });

  it("does not give two actions the same keys", () => {
    const keys = defaultKeys(false);
    expect(refusalOf("review", keys.versions, keys, false)).toContain(SHORTCUTS.versions);
    expect(refusalOf("review", keys.review, keys, false)).toBe("");
    expect(refusalOf("review", "Alt+Shift+J", keys, false)).toBe("");
  });

  it("keeps what the person chose, and goes back to the usual keys when what was saved is not valid", () => {
    saveKeys({ ...defaultKeys(false), review: "Alt+Shift+J" }, false);
    expect(readKeys(false).review).toBe("Alt+Shift+J");
    expect(readKeys(false).versions).toBe(defaultKeys(false).versions);
    for (const broken of ["{", "[]", "null", '{"review":"Ctrl+R"}', '{"review":3}', '{"review":"Alt+Shift+H"}']) {
      localStorage.setItem("chat-shortcuts", broken);
      expect({ broken, keys: readKeys(false) }).toEqual({ broken, keys: defaultKeys(false) });
    }
    saveKeys(defaultKeys(false), false);
    expect(localStorage.getItem("chat-shortcuts")).toBeNull();
  });

  it("says them with the names of each keyboard", () => {
    expect(labelOf("Alt+Shift+H", false)).toBe("Alt + Shift + H");
    expect(labelOf("Ctrl+K", false)).toBe("Ctrl + K");
    expect(labelOf("Meta+K", true)).toBe("⌘K");
    expect(labelOf("Ctrl+Shift+H", true)).toBe("⌃⇧H");
    expect(labelOf("Alt+ArrowUp", true)).toBe("⌥↑");
  });
});
