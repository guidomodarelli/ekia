/**
 * Why the camera viewer's mannequin did not load (`mannequin-model.ts`). It lives apart from the 3D, without Three.js,
 * so the viewer (`camera-viewer.tsx`) tells it from the other failures of the 3D without loading the 3D's chunk.
 */

/** The mannequin's model could not be loaded: Reloop did not answer, answered an error or sent a broken file. */
export class MannequinModelError extends Error {
  override readonly name = "MannequinModelError";
  /** What was asked for. */
  readonly url: string;
  /** What Reloop answered; 0 when it did not answer. */
  readonly status: number;
  /** Short and safe to show on the page. */
  readonly userMessage: string;

  /**
   * @param details the URL, Reloop's answer (0 without one), whether the file came but is not a GLB Three.js can read,
   *   and the original error.
   */
  constructor(details: { url: string; status: number; broken?: boolean; cause?: unknown }) {
    const answer = details.status ? String(details.status) : "sin respuesta";
    super(
      `mannequin-model:loadMannequinModel GET ${details.url} → ${answer}` +
        (details.broken ? " (llegó, pero no es un GLB que Three.js pueda leer)" : ""),
      { cause: details.cause },
    );
    this.url = details.url;
    this.status = details.status;
    this.userMessage = details.broken
      ? "El archivo del maniquí está roto."
      : details.status
        ? `Reloop respondió ${details.status} al pedir el maniquí.`
        : "Reloop no respondió al pedir el maniquí.";
  }
}
