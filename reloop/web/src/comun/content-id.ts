/** The kit uses twelve hexadecimal digits for ideas, episodes and story frames, including over HTTP on the LAN. */
const CONTENT_ID_BYTES = 6;
const pattern = new RegExp("^[a-f0-9]{" + 2 * CONTENT_ID_BYTES + "}$");

/** Check a reserved id before using it as a storage key. */
export const isContentId = (id: string) => pattern.test(id);

/** Keep the same identity from the first render to the saved version, even when a request is retried. */
export const newContentId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(CONTENT_ID_BYTES)), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
