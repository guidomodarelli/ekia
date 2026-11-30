/**
 * The camera viewer's mannequin model: `mannequin.glb`, made in Blender by `reloop/blender/mannequin.py` from the same
 * measures as `body.ts` (`body-measures.json`). Vite ships it from `web/public/models/` with a fixed name and Reloop
 * serves it as a static file. It loads only when the viewer opens (this module goes in the 3D's lazy chunk, with
 * Three.js), and `mannequin.ts` turns it into the posed mannequin.
 */
import type { Group } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MannequinModelError } from "./mannequin-model-error.ts";

/** Where Reloop serves the model (from `web/public/models/mannequin.glb`). */
export const MANNEQUIN_MODEL_PATH = "/models/mannequin.glb";

/**
 * Downloads and parses the model.
 *
 * @param url where it is: by default, {@link MANNEQUIN_MODEL_PATH} on the page's own Reloop.
 * @returns its scene: the template `createMannequin` copies.
 * @throws {MannequinModelError} when Reloop does not answer, answers an error (a Reloop compiled without the model) or
 *   sends something that is not a GLB.
 */
export async function loadMannequinModel(
  url: string = new URL(MANNEQUIN_MODEL_PATH, document.baseURI).href,
): Promise<Group> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (networkError) {
    throw new MannequinModelError({ url, status: 0, cause: networkError });
  }
  if (!response.ok) throw new MannequinModelError({ url, status: response.status });
  try {
    return await parseMannequinModel(await response.arrayBuffer());
  } catch (readError) {
    // it came cut or it is not a GLB: either way the file the page got is not the model
    throw new MannequinModelError({ url, status: response.status, broken: true, cause: readError });
  }
}

/**
 * Parses the model's bytes with Three.js' `GLTFLoader`.
 *
 * @param data the GLB.
 * @returns its scene: the template `createMannequin` copies.
 * @throws when the bytes are not a GLB Three.js can read.
 */
export async function parseMannequinModel(data: ArrayBuffer): Promise<Group> {
  return (await new GLTFLoader().parseAsync(data, "")).scene;
}
