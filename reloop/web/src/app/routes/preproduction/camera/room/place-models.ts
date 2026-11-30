/**
 * Loads the camera viewer's places and furniture (`room-places.ts` says which and where), with the viewer's own
 * `GLTFLoader` (`mannequin-model.ts`): in the 3D's lazy chunk.
 */
import type { Group } from "three";
import { parseMannequinModel } from "../mannequin-model.ts";

const REGENERATE =
  'regeneralos con: "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python reloop/blender/diorama.py';

/** A place or the furniture could not be loaded: Reloop did not answer, answered an error or sent a broken file. */
export class PlaceModelError extends Error {
  override readonly name = "PlaceModelError";
  /** Short and safe to show on the page. */
  readonly userMessage: string;

  /**
   * @param details the URL, Reloop's answer (0 without one), whether it came broken, and the original error.
   */
  constructor(details: { url: string; status: number; broken?: boolean; cause?: unknown }) {
    const answer = details.status ? String(details.status) : "sin respuesta";
    super(
      `place-models:loadPlaceModel GET ${details.url} → ${answer}${details.broken ? " (no es un GLB que Three.js pueda leer)" : ""}: ${REGENERATE}`,
      { cause: details.cause },
    );
    this.userMessage = details.broken
      ? "El archivo de la habitación está roto: va el set de siempre."
      : `No se pudo bajar la habitación (${answer}): va el set de siempre.`;
  }
}

/**
 * Downloads and parses a place or the furniture.
 *
 * @param path where Reloop serves it.
 * @param base the page's address (the default) or another Reloop's.
 * @returns its scene.
 * @throws {PlaceModelError} when Reloop does not answer, answers an error or sends something that is not a GLB.
 */
export async function loadPlaceModel(path: string, base: string = document.baseURI): Promise<Group> {
  const url = new URL(path, base).href;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (networkError) {
    throw new PlaceModelError({ url, status: 0, cause: networkError });
  }
  if (!response.ok) throw new PlaceModelError({ url, status: response.status });
  try {
    return await parseMannequinModel(await response.arrayBuffer());
  } catch (readError) {
    throw new PlaceModelError({ url, status: response.status, broken: true, cause: readError });
  }
}
