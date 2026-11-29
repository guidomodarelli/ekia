/** The messages the person sees when a call to Felia's API fails: built only here, so every page says the same. */

/** Felia did not answer (it is off, or the connection dropped). */
export const FELIA_OFF_MESSAGE =
  "No hay conexión con Felia. Fijate que esté prendida (python tools/felia.py open) y probá de nuevo.";

/**
 * Felia answered with an error status.
 *
 * @param details the status, the `error` Felia sent (if any) and the request id (if any).
 * @returns the message for the page.
 */
export function apiErrorMessage(details: {
  status: number;
  serverMessage: string | null;
  requestId: string | null;
}): string {
  const what = details.serverMessage ?? "un error";
  const reference = details.requestId ? `, pedido ${details.requestId}` : "";
  return `Felia respondió: ${what} (error ${details.status}${reference}).`;
}

/**
 * Felia answered OK but the body is not JSON (an HTML page, a cut answer).
 *
 * @param path the API route.
 * @returns the message for the page.
 */
export function notJsonMessage(path: string): string {
  return `Felia respondió algo que no es JSON en ${path}.`;
}
