/**
 * The mannequin's model straight from the disk (`web/public/<MANNEQUIN_MODEL_PATH>`, what Vite ships and Reloop serves),
 * parsed the way the viewer parses it (`parseMannequinModel`): for the tests of the 3D scene, which run in jsdom without
 * a server, and for the model's contract test.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Group } from "three";
import {
  MANNEQUIN_MODEL_PATH,
  parseMannequinModel,
} from "../../web/src/app/routes/preproduction/camera/mannequin-model.ts";

/** Where the model is on the disk: the file the viewer's URL answers with. */
export const MANNEQUIN_MODEL_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "web",
  "public",
  ...MANNEQUIN_MODEL_PATH.split("/").filter(Boolean),
);

/**
 * Reads and parses the model.
 *
 * @returns the model's scene, as the viewer gets it.
 */
export async function readMannequinModel(): Promise<Group> {
  const bytes = readFileSync(MANNEQUIN_MODEL_FILE);
  // a copy in the page's own ArrayBuffer (jsdom's, not Node's): GLTFLoader tells a binary GLB by `instanceof ArrayBuffer`
  const data = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(data).set(bytes);
  return parseMannequinModel(data);
}
