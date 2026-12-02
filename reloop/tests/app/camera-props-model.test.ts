/**
 * The camera viewer's realistic props (`web/public/models/prop-*.glb`, made in Blender by `reloop/blender/simready.py`
 * from NVIDIA's SimReady assets) against what the code reads from them: one baked material with its WebP texture, as
 * the furniture; one node per pose with its origin where the prop touches the desk (resting on it, not through it), its
 * face's node where the engine frames it (`ALARM_CLOCK` in `shot-plan.ts`), the size of a real alarm clock, a mesh light
 * enough for the phone and the file within its budget. Parsed by the viewer's own `GLTFLoader`, without the texture
 * (jsdom decodes no images). The credits of the asset (CC BY 4.0) go with the files.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Box3, Vector3, type Mesh, type Object3D } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { ALARM_CLOCK } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { PROP_MODELS, propFaceNode, propNode } from "../../web/src/app/routes/preproduction/camera/room/room-places.ts";
import { modelFile, readRoomModel } from "./room-model-files.ts";

const REGENERATE =
  'regeneralo con: "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python reloop/blender/simready.py -- --download (unos 4 minutos)';
/** The most the clock may weigh: it downloads with the viewer on the phone (`/lite`) when a shot has it. */
const CLOCK_BUDGET_BYTES = 450 * 1024;
/** The most triangles it may have (the phone draws it with the room). */
const MOST_TRIANGLES = 12_000;
/** How close the GLB has to be to the engine's numbers. */
const TOLERANCE = 0.004;
const file = modelFile(PROP_MODELS.alarmClock.path);
let model: Object3D;

/** The JSON chunk of a GLB. */
function glbJson(bytes: Buffer) {
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8")) as {
    materials?: { name?: string; pbrMetallicRoughness?: { baseColorTexture?: unknown } }[];
    images?: { mimeType?: string }[];
    meshes?: unknown[];
    extensionsUsed?: string[];
  };
}

/** The node of the model with this name; fails saying which one and how to make it again. */
function node(name: string): Object3D {
  const found = model.getObjectByName(name);
  expect(found, `ERROR: ${path.basename(file)} no tiene el nodo «${name}». CÓMO: ${REGENERATE}`).toBeTruthy();
  return found!;
}

beforeAll(async () => {
  if (!existsSync(file)) throw new Error(`camera-props-model: falta ${file}. CÓMO: ${REGENERATE}`);
  model = await readRoomModel(PROP_MODELS.alarmClock.path);
});

describe("the alarm clock's model", () => {
  it("is baked like the furniture: one material, `baked`, with its WebP texture, and one mesh for both poses", () => {
    const json = glbJson(readFileSync(file));
    expect((json.materials ?? []).map((material) => material.name)).toEqual(["baked"]);
    expect(json.materials?.[0]?.pbrMetallicRoughness?.baseColorTexture, "el material muestra la textura").toBeTruthy();
    expect((json.images ?? []).map((image) => image.mimeType)).toEqual(["image/webp"]);
    expect(json.meshes).toHaveLength(1);
    expect(json.extensionsUsed ?? []).toEqual(["EXT_texture_webp"]);
  });

  it("is light enough for the phone", () => {
    expect(statSync(file).size).toBeLessThan(CLOCK_BUDGET_BYTES);
    const mesh = node(`${propNode("alarmClock", "standing")}-mesh`) as Mesh;
    const index = mesh.geometry.getIndex();
    const triangles = (index ? index.count : mesh.geometry.getAttribute("position").count) / 3;
    expect(triangles).toBeGreaterThan(3000); // its bells, its handle and its legs still read as round
    expect(triangles).toBeLessThan(MOST_TRIANGLES);
  });

  for (const pose of PROP_MODELS.alarmClock.poses)
    it(`«${pose}»: rests on the desk at its origin, its face where the engine frames it, its footprint the engine's`, () => {
      const root = node(propNode("alarmClock", pose));
      expect(root.position.toArray(), "el código pone el nodo: su origen es donde toca la mesa").toEqual([0, 0, 0]);
      const bounds = new Box3().setFromObject(node(`${propNode("alarmClock", pose)}-mesh`));
      // on the desk: not through it, not floating
      expect(bounds.min.y).toBeGreaterThan(-TOLERANCE);
      expect(bounds.min.y).toBeLessThan(TOLERANCE);
      const face = node(propFaceNode("alarmClock", pose)).getWorldPosition(new Vector3());
      ALARM_CLOCK.face[pose].forEach((value, axis) => expect(face.getComponent(axis)).toBeCloseTo(value, 2));
      const { x, z } = ALARM_CLOCK.footprint[pose];
      for (const [measured, expected] of [
        [bounds.min.x, x[0]],
        [bounds.max.x, x[1]],
        [bounds.min.z, z[0]],
        [bounds.max.z, z[1]],
      ] as const)
        expect(Math.abs(measured - expected), `huella de «${pose}»`).toBeLessThan(TOLERANCE * 2);
    });

  it("is the size of a real alarm clock, its face toward the phone when it stands and up when it lies", () => {
    const standing = new Box3()
      .setFromObject(node(`${propNode("alarmClock", "standing")}-mesh`))
      .getSize(new Vector3());
    expect(standing.y).toBeGreaterThan(0.15);
    expect(standing.y).toBeLessThan(0.32);
    // the face is the front: toward +Z standing (the phone), up lying
    expect(ALARM_CLOCK.face.standing[2]).toBeGreaterThan(0.03);
    const lying = new Box3().setFromObject(node(`${propNode("alarmClock", "lying")}-mesh`));
    expect(ALARM_CLOCK.face.lying[1]).toBeGreaterThan(lying.max.y - 0.02);
    // lying, its top (the bells) goes away from the person (+Z), so it reads upright from above
    expect(lying.max.z).toBeGreaterThan(-lying.min.z);
  });

  it("carries its credits (CC BY 4.0) next to it", () => {
    const credits = readFileSync(path.join(path.dirname(file), "CREDITS.md"), "utf8");
    expect(credits).toMatch(/measurement_clock_alarm_a01/);
    expect(credits).toMatch(/NVIDIA/);
    expect(credits).toMatch(/CC BY 4\.0/);
    expect(credits).toMatch(/huggingface\.co\/datasets\/nvidia\/simready-assets/);
    expect(credits).toMatch(/prop-clock\.glb/);
  });
});
