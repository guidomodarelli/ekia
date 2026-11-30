/**
 * The video page's keyboard, the same as the new Reloop's: Q in · E out · W good/bad · A S D back, play or pause,
 * forward · ← → one frame · C R O F P T tools · V fill the window · [ ] previous/next video · ? the help. J K L and I
 * still work as before (they are not shown).
 */

/** A drawing tool. */
export type DrawingTool = "pin" | "rect" | "ellipse" | "arrow" | "pen" | "text";

/** What a key does. */
export type ShortcutAction =
  | { action: "in" | "out" | "cycleVerdict" | "playPause" | "togglePlay" | "mute" | "fillWindow" | "help" | "undo" }
  | { action: "escape" }
  | { action: "tool"; tool: DrawingTool }
  | { action: "shuttle" | "frame" | "navigate"; direction: 1 | -1 };

/** The tool of each key. */
export const TOOL_KEYS: Readonly<Record<string, DrawingTool>> = {
  c: "pin",
  r: "rect",
  o: "ellipse",
  f: "arrow",
  p: "pen",
  t: "text",
};

/** The fields of a key press the keyboard reads. */
export type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/**
 * What a key does on the video page, outside a text field.
 *
 * @param event the key press.
 * @param canComment whether this person can comment (with comments closed, Q, E and W do nothing).
 * @returns the action, or `null` when the key does nothing here.
 */
export function shortcutFor(event: KeyPress, canComment: boolean): ShortcutAction | null {
  const { key } = event;
  const letter = key.length === 1 ? key.toLowerCase() : key;
  if (key === "Escape") return { action: "escape" };
  // [ ] (on Spanish keyboards they come with Option or AltGr, so Alt is accepted) or Shift+← →: previous / next video
  if ((key === "[" || key === "]") && !event.metaKey && (!event.ctrlKey || event.altKey))
    return { action: "navigate", direction: key === "]" ? 1 : -1 };
  if (
    event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    (key === "ArrowLeft" || key === "ArrowRight")
  )
    return { action: "navigate", direction: key === "ArrowRight" ? 1 : -1 };
  if ((event.metaKey || event.ctrlKey) && letter === "z") return { action: "undo" };
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (key === "?") return { action: "help" };
  if (letter === "q" || letter === "i") return canComment ? { action: "in" } : null;
  if (letter === "e") return canComment ? { action: "out" } : null;
  if (letter === "w") return canComment ? { action: "cycleVerdict" } : null;
  const tool = TOOL_KEYS[letter];
  if (tool) return { action: "tool", tool };
  if (letter === "s" || letter === "k") return { action: "playPause" };
  if (letter === "m") return { action: "mute" };
  if (letter === "v") return { action: "fillWindow" };
  if (letter === "a" || letter === "j") return { action: "shuttle", direction: -1 };
  if (letter === "d" || letter === "l") return { action: "shuttle", direction: 1 };
  if (key === "ArrowRight" || key === "ArrowLeft") return { action: "frame", direction: key === "ArrowRight" ? 1 : -1 };
  if (key === " ") return { action: "togglePlay" };
  return null;
}
