/** Characters that cannot appear unescaped in HTML, neither in content nor inside an attribute, with their entity. */
const HTML_ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const HTML_SPECIAL_CHARACTERS = /[&<>"']/g;

/**
 * Escapes a text to put it into HTML (content or an attribute in single or double quotes). It is the only way to put
 * text into HTML in Reloop: the pages use it as `window.escapeHtml`.
 *
 * @param text what will be shown; `null` and `undefined` become empty and anything else becomes text with `String`.
 * @returns the text without any character the browser could read as HTML.
 */
export function escapeHtml(text: unknown): string {
  return String(text ?? "").replace(HTML_SPECIAL_CHARACTERS, (character) => HTML_ENTITIES[character] ?? character);
}
