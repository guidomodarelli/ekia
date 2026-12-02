/**
 * The camera viewer's places, furniture and props straight from the disk (`web/public/models/`, what Vite ships and Reloop
 * serves), parsed the way the viewer parses them, for the tests: jsdom decodes no images (the browser does), so they are
 * parsed without their texture; the texture itself is checked by `camera-places-model.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Group } from "three";
import { parseMannequinModel } from "../../web/src/app/routes/preproduction/camera/mannequin-model.ts";

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "public");

/** Where a model the viewer asks for at `published` is on the disk. */
export const modelFile = (published: string) => path.join(PUBLIC_DIR, ...published.split("/").filter(Boolean));

/** A GLB without its textures (its images, textures and samplers, and the materials' references to them). */
export function withoutTexture(bytes: Buffer): Buffer {
  const jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const material of json.materials ?? []) {
    delete material.pbrMetallicRoughness?.baseColorTexture;
    delete material.pbrMetallicRoughness?.metallicRoughnessTexture;
    delete material.normalTexture;
    delete material.occlusionTexture;
    delete material.emissiveTexture;
  }
  json.extensionsUsed = (json.extensionsUsed ?? []).filter((name: string) => name !== "EXT_texture_webp");
  json.extensionsRequired = (json.extensionsRequired ?? []).filter((name: string) => name !== "EXT_texture_webp");
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += " ";
  const jsonChunk = Buffer.from(text, "utf8");
  const rest = bytes.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.write("glTF", 0, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + jsonChunk.length + rest.length, 8);
  header.writeUInt32LE(jsonChunk.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, jsonChunk, rest]);
}

/**
 * Reads and parses a place or the furniture, without its texture.
 *
 * @param published where the viewer asks for it (`placeModelPath`, `FURNITURE_MODEL_PATH`, `PROP_MODELS`).
 * @returns its scene.
 */
export async function readRoomModel(published: string): Promise<Group> {
  const bytes = withoutTexture(readFileSync(modelFile(published)));
  // a copy in the page's own ArrayBuffer (jsdom's, not Node's): GLTFLoader tells a binary GLB by `instanceof ArrayBuffer`
  const data = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(data).set(bytes);
  const scene = await parseMannequinModel(data);
  scene.updateMatrixWorld(true);
  return scene;
}
