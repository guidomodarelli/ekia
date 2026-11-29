/**
 * Copies a text to the clipboard. Where `navigator.clipboard` is missing or refuses (an old Safari, a page opened over
 * http on the home wifi), it copies through a hidden field, the way the old page did.
 *
 * @param text what to copy.
 */
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (clipboardError) {
    console.warn("preproduction:copyToClipboard sin navigator.clipboard, copio con un campo oculto", clipboardError);
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    document.execCommand("copy");
    field.remove();
  }
}
