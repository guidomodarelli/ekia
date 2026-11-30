/** The messages the person sees when a call to Reloop's API fails: built only here, so every page says the same. */

/** Reloop did not answer (it is off, or the connection dropped). */
export const RELOOP_OFF_MESSAGE =
  "No hay conexión con Reloop. Fijate que esté prendido (python tools/reloop.py open) y probá de nuevo.";

/**
 * Reloop answered with an error status.
 *
 * @param details the status, the `error` Reloop sent (if any) and the request id (if any).
 * @returns the message for the page.
 */
export function apiErrorMessage(details: {
  status: number;
  serverMessage: string | null;
  requestId: string | null;
}): string {
  const what = details.serverMessage ?? "un error";
  const reference = details.requestId ? `, pedido ${details.requestId}` : "";
  return `Reloop respondió: ${what} (error ${details.status}${reference}).`;
}

/**
 * Reloop answered OK but the body is not JSON (an HTML page, a cut answer).
 *
 * @param path the API route.
 * @returns the message for the page.
 */
export function notJsonMessage(path: string): string {
  return `Reloop respondió algo que no es JSON en ${path}.`;
}
