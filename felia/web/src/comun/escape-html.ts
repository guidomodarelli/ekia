/** Caracteres que no pueden ir sueltos en HTML, ni en el contenido ni dentro de un atributo, con su entidad. */
const HTML_ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const HTML_SPECIAL_CHARACTERS = /[&<>"']/g;

/**
 * Escapa un texto para meterlo en HTML (contenido o atributo entre comillas simples o dobles). Es la única forma de
 * meter texto en HTML en Felia: las páginas lo usan como `window.esc`.
 *
 * @param text lo que se va a mostrar; `null` y `undefined` quedan vacíos y el resto se pasa a texto con `String`.
 * @returns el texto sin ningún carácter que el navegador pueda leer como HTML.
 */
export function escapeHtml(text: unknown): string {
  return String(text ?? "").replace(HTML_SPECIAL_CHARACTERS, (character) => HTML_ENTITIES[character] ?? character);
}
