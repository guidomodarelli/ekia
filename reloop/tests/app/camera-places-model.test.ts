/**
 * The camera viewer's places and furniture (`web/public/models/place-<lugar>.glb` and `furniture.glb`, made in Blender
 * by `reloop/blender/diorama.py`) against what the code reads from them: each place is one mesh with its light baked in
 * one texture (one material, `baked`) and the nodes that say where the lamp and the window are; the furniture is one
 * node per piece, with its light baked too, each with its origin where the engine (`shot-plan.ts`) puts that piece, so
 * the code places it from the plan: the armchair's or the chair's seat at the seat's height, the desk's top, the
 * notebook, the laptop and the standing screen of the size the engine gives them. Within a weight budget, and parsed by
 * the viewer's own `GLTFLoader` (`parseMannequinModel`), as the viewer does.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Box3, Vector3, type Group, type Mesh, type Object3D } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { planShot, type StageProps } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import {
  FURNITURE_MODEL_PATH,
  FURNITURE_NODES,
  PLACES,
  placeModelPath,
} from "../../web/src/app/routes/preproduction/camera/room/room-places.ts";
import { modelFile, readRoomModel } from "./room-model-files.ts";

const REGENERATE =
  'regeneralos con: "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python reloop/blender/diorama.py (unos 20 minutos)';
/** The most each file may weigh: one place and the furniture download when the viewer opens. */
const PLACE_BUDGET_BYTES = 450 * 1024;
const FURNITURE_BUDGET_BYTES = 350 * 1024;
/** The only extension the files may ask for: WebP textures, which Three.js reads without a decoder. */
const ALLOWED_EXTENSIONS = ["EXT_texture_webp"];
const context = { text: "Esto que te voy a contar cambia cómo grabás", wordsPerSecond: 2.5 };

/** The JSON chunk of a GLB. */
function glbJson(file: string): { extensionsUsed?: string[]; materials?: { name?: string }[] } {
  const bytes = readFileSync(file);
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
}

/** The file's one texture: a WebP image the baked material uses as its color. */
function expectWebpTexture(file: string): void {
  const json = glbJson(file) as {
    images?: { mimeType?: string }[];
    materials?: { pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
  };
  expect((json.images ?? []).map((image) => image.mimeType)).toEqual(["image/webp"]);
  expect(json.materials?.[0]?.pbrMetallicRoughness?.baseColorTexture, "el material muestra la textura").toBeTruthy();
}

/** The node of a model with this name; fails saying which one and how to make it again. */
function node(root: Object3D, name: string, file: string): Object3D {
  const found = root.getObjectByName(name);
  expect(found, `ERROR: ${path.basename(file)} no tiene el nodo «${name}». CÓMO: ${REGENERATE}`).toBeTruthy();
  return found!;
}

/** A file's single baked material, whatever node uses it. */
function expectOneBakedMaterial(file: string): void {
  const json = glbJson(file);
  expect(
    (json.materials ?? []).map((material) => material.name),
    `ERROR: ${path.basename(file)} tiene que tener un solo material, «baked», con su luz horneada. CÓMO: ${REGENERATE}`,
  ).toEqual(["baked"]);
  for (const extension of json.extensionsUsed ?? []) expect(ALLOWED_EXTENSIONS).toContain(extension);
}

const propsOf = (shot: Parameters<typeof planShot>[0]): StageProps => planShot(shot, context).props;

describe("the places", () => {
  for (const place of PLACES)
    it(`«${place}»: one baked mesh, the lamp's and the window's nodes, within its budget`, async () => {
      const file = modelFile(placeModelPath(place));
      expect(existsSync(file), `ERROR: falta ${file}. CÓMO: ${REGENERATE}`).toBe(true);
      expect(statSync(file).size).toBeLessThan(PLACE_BUDGET_BYTES);
      expectOneBakedMaterial(file);
      expectWebpTexture(file);
      const model = await readRoomModel(placeModelPath(place));
      const room = node(model, "room", file) as Mesh;
      expect(room.isMesh).toBe(true);
      expect(room.geometry.getAttribute("uv"), "la malla trae las coordenadas de su textura").toBeTruthy();
      const lamp = node(model, "anchor-lamp", file).getWorldPosition(new Vector3());
      expect(lamp.y).toBeGreaterThan(1);
      const window = node(model, "anchor-window", file).getWorldPosition(new Vector3());
      expect(window.x).toBeGreaterThan(2);
    });
});

describe("the furniture", () => {
  let model: Group;
  const file = modelFile(FURNITURE_MODEL_PATH);
  beforeAll(async () => {
    if (!existsSync(file)) throw new Error(`ERROR: falta ${file}. CÓMO: ${REGENERATE}`);
    model = await readRoomModel(FURNITURE_MODEL_PATH);
  });

  /** A piece's box, in its own frame (its origin where the engine puts it). */
  const boxOf = (name: string) => new Box3().setFromObject(node(model, name, file));

  it("is within its budget, with one baked material", () => {
    expect(statSync(file).size).toBeLessThan(FURNITURE_BUDGET_BYTES);
    expectOneBakedMaterial(file);
    expectWebpTexture(file);
  });

  it("has the armchair's and the chair's seat at the seat's height the engine sits the person on", () => {
    const armchair = propsOf({ postura: "sentado", lugar: "en el sillón" }).seat!;
    const chair = propsOf({ postura: "sentado", gesto: "escribe", lugar: "en el escritorio" }).seat!;
    expect([armchair.kind, chair.kind]).toEqual(["sillon", "silla"]);
    for (const [name, seat] of [
      [FURNITURE_NODES.armchair, armchair],
      [FURNITURE_NODES.chair, chair],
    ] as const) {
      const top = node(model, `${name}-seat-top`, file).getWorldPosition(new Vector3());
      expect(top.y, `el asiento de «${name}»`).toBeCloseTo(seat.height, 2);
      expect(Math.hypot(top.x - seat.position[0], top.z - seat.position[2])).toBeLessThan(0.15);
    }
  });

  it("has the desk's top, its size and the notebook where the engine puts them", () => {
    const props = propsOf({ postura: "sentado", gesto: "escribe", lugar: "en el escritorio" });
    // the desk's origin is the middle of its top (`StageProps.desk.center`), its legs down to the floor
    const desk = boxOf(FURNITURE_NODES.desk);
    expect(desk.min.y).toBeCloseTo(-props.desk!.height, 2);
    const deskTop = boxOf(`${FURNITURE_NODES.desk}-top`);
    expect(deskTop.max.y).toBeCloseTo(0, 2);
    expect(deskTop.max.x - deskTop.min.x).toBeCloseTo(props.desk!.width, 2);
    expect(deskTop.max.z - deskTop.min.z).toBeCloseTo(props.desk!.depth, 2);
    node(model, "anchor-mug", file);
    const notebook = boxOf(FURNITURE_NODES.notebook);
    expect(notebook.max.x - notebook.min.x).toBeCloseTo(0.21, 2);
    expect(notebook.max.z - notebook.min.z).toBeCloseTo(0.28, 2);
    expect(notebook.max.y).toBeCloseTo(0, 1); // the page at its origin (the pen lies on it)
  });

  it("has the laptop and the standing screen of the size the engine gives them, facing +Z", () => {
    const laptop = propsOf({ postura: "sentado", angulo: "sobre_hombro", lugar: "en el escritorio" }).screen!;
    const standing = propsOf({ plano: "pantalla" }).screen!;
    expect([laptop.base, standing.base]).toEqual(["laptop", "stand"]);
    for (const [name, screen] of [
      [FURNITURE_NODES.laptop, laptop],
      [FURNITURE_NODES.screen, standing],
    ] as const) {
      const display = boxOf(`${name}-display`);
      expect(display.max.x - display.min.x, `el ancho de «${name}»`).toBeCloseTo(screen.size[0], 2);
      expect(display.max.y - display.min.y, `el alto de «${name}»`).toBeCloseTo(screen.size[1], 2);
      expect((display.max.y + display.min.y) / 2, `«${name}» centrado en su origen`).toBeCloseTo(0, 2);
      // the display faces +Z: its lid or frame is behind it
      expect(boxOf(name).min.z, `«${name}» mira hacia +Z`).toBeLessThan(display.min.z - 0.004);
    }
    // the standing screen's pole: one meter tall from the floor, the code stretches it to the screen
    const pole = boxOf(FURNITURE_NODES.screenPole);
    expect(pole.min.y).toBeCloseTo(0, 2);
    expect(pole.max.y).toBeCloseTo(1, 2);
  });
});
