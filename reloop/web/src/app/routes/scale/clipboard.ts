/**
 * «Copiar para Claude»: copies with the Clipboard API and, where the browser does not have it (Reloop opened by its
 * network address from the phone, which is not a secure origin), with a hidden text field, as the old page did.
 */

/**
 * Copies `text`.
 *
 * @returns whether it was copied.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (clipboardError) {
      console.warn("scale-clipboard:copyToClipboard el navegador no dejó usar el portapapeles", clipboardError);
    }
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  let copied = false;
  try {
    copied = typeof document.execCommand === "function" && document.execCommand("copy");
  } catch (commandError) {
    console.warn("scale-clipboard:copyToClipboard execCommand('copy') falló", commandError);
  }
  field.remove();
  return copied;
}
