/**
 * The mannequin's model (`web/public/models/mannequin.glb`, made in Blender by `reloop/blender/mannequin.py`) against
 * what the code reads from it: each joint's node exactly where `body.ts` puts it and with no turn at rest (the poses of
 * `mannequin.ts` turn them as Three.js' Euler angles, so a pivot out of place moves the hands away from the phone), the
 * crown and the chin of a real head, the feet on the floor, the named parts the code shows and hides, the material slots
 * the theme colors and the weight budget. It parses the real file with Three.js' `GLTFLoader`, as the viewer does.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { Box3, Quaternion, Vector3, type Group, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import {
  BODY,
  armJoints,
  headHeightOf,
  headTopOf,
  hipHeightOf,
  shoulderOf,
  type Side,
} from "../../web/src/app/routes/preproduction/camera/body.ts";
import { MANNEQUIN_MODEL_FILE as MODEL_FILE, readMannequinModel } from "./mannequin-model-file.ts";

/** The most the model may weigh: it downloads each time the viewer opens. */
const MODEL_BUDGET_BYTES = 250 * 1024;
/** How far a pivot may be from where `body.ts` puts it, in meters. */
const PIVOT_TOLERANCE = 1e-4;
const SIDES: readonly Side[] = ["left", "right"];
const REGENERATE =
  'regenerá el modelo con: "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python reloop/blender/mannequin.py';

let model: Group;

beforeAll(async () => {
  if (!existsSync(MODEL_FILE))
    throw new Error(
      `ERROR: falta ${MODEL_FILE}. POR QUÉ: el visor de cámara no tiene maniquí sin él. CÓMO: ${REGENERATE}`,
    );
  model = await readMannequinModel();
  model.updateMatrixWorld(true);
});

/** The node of the model with this name; fails saying which one is missing. */
function part(name: string): Object3D {
  const found = model.getObjectByName(name);
  expect(found, `ERROR: mannequin.glb no tiene el nodo «${name}». CÓMO: ${REGENERATE}`).toBeTruthy();
  return found!;
}

const worldPosition = (name: string) => part(name).getWorldPosition(new Vector3()).toArray();

/** The JSON chunk of the GLB: what the file asks the browser to support. */
function glbJson(): { extensionsUsed?: string[]; images?: unknown[]; textures?: unknown[] } {
  const bytes = readFileSync(MODEL_FILE);
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
}

describe("the mannequin's model", () => {
  it("weighs less than its budget, with no textures and no compression the viewer would need a decoder for", () => {
    expect(statSync(MODEL_FILE).size).toBeLessThan(MODEL_BUDGET_BYTES);
    const json = glbJson();
    expect([json.images ?? [], json.textures ?? [], json.extensionsUsed ?? []]).toEqual([[], [], []]);
  });

  it("has each joint where body.ts puts it, standing, with no turn at rest", () => {
    const hips = hipHeightOf(false);
    const expected: Record<string, number[]> = { mannequin: [0, 0, 0], pelvis: [0, hips, 0] };
    for (const side of SIDES) {
      const arm = armJoints(side, { raise: 0, spread: 0, elbow: 0 }, false);
      const outward = side === "left" ? 1 : -1;
      expected[`upper-arm-${side}`] = [...shoulderOf(side, false)];
      expected[`forearm-${side}`] = [...arm.elbow];
      expected[`hand-${side}`] = [...arm.hand];
      expected[`thigh-${side}`] = [outward * BODY.hipHalfWidth, hips, 0];
      expected[`shin-${side}`] = [outward * BODY.hipHalfWidth, hips - BODY.thigh, 0];
    }
    expected["head"] = [0, headHeightOf(false), 0];
    for (const [name, where] of Object.entries(expected)) {
      const [x, y, z] = worldPosition(name);
      const off = Math.hypot(x! - where[0]!, y! - where[1]!, z! - where[2]!);
      expect(
        off,
        `ERROR: el pivote de «${name}» está a ${off.toFixed(4)} m de donde lo pone body.ts (${where.map((value) => value.toFixed(3)).join(", ")}). POR QUÉ: las poses giran ese nodo, y la mano no llegaría al celu ni la cabeza al encuadre. CÓMO: ${REGENERATE}`,
      ).toBeLessThan(PIVOT_TOLERANCE);
      const node = part(name);
      expect(
        node.quaternion.angleTo(new Quaternion()),
        `ERROR: «${name}» viene girado en reposo. CÓMO: dejá su rotación en cero en reloop/blender/mannequin.py`,
      ).toBeLessThan(1e-6);
      expect(node.scale.toArray()).toEqual([1, 1, 1]);
    }
  });

  it("has a real head's size, its crown and chin where body.ts says, the neck showing and the feet on the floor", () => {
    const head = new Box3().setFromObject(part("head"));
    const chin = headHeightOf(false) - BODY.head.height / 2;
    expect(head.max.y).toBeCloseTo(headTopOf(false), 3);
    expect(head.min.y).toBeCloseTo(chin, 3);
    expect(head.max.x - head.min.x).toBeCloseTo(BODY.head.width, 2);
    // the neck goes into the head (no gap under the chin) and shows between the chin and the shoulders
    const neck = new Box3().setFromObject(part("neck"));
    expect(neck.max.y).toBeGreaterThan(chin);
    expect(chin - new Box3().setFromObject(part("shoulder-left")).max.y).toBeGreaterThan(0.02);
    const body = new Box3().setFromObject(part("mannequin"));
    expect(body.min.y).toBeCloseTo(0, 3);
  });

  it("has the face, the shoulders and the hands' parts the code shows and hides", () => {
    const eyes = ["eye-left", "eye-right"].map((name) => part(name) as Mesh);
    const headCenter = part("head").getWorldPosition(new Vector3());
    for (const eye of eyes) {
      expect(eye.getWorldPosition(new Vector3()).z - headCenter.z).toBeGreaterThan(0.05);
      expect((eye.material as { name: string }).name).toBe("ink");
    }
    expect(part("nose").getWorldPosition(new Vector3()).z - headCenter.z).toBeGreaterThan(0.07);
    for (const side of SIDES) {
      const cap = new Box3().setFromObject(part(`shoulder-${side}`));
      expect(cap.max.x - cap.min.x).toBeCloseTo(2 * BODY.shoulderRadius, 3);
      expect(part(`shoulder-${side}`).parent?.name).toBe("pelvis");
    }
    const hand = part("hand-right");
    for (const name of ["mitten-right", "finger-0", "finger-1", "finger-2", "finger-3", "finger-4"])
      expect(part(name).parent, `«${name}» cuelga de la mano derecha`).toBe(hand);
  });

  it("is painted: a shirt, trousers, sneakers, warm skin and hair, each on its segments, each with its own color", () => {
    const materials = new Map<string, string>();
    model.traverse((object) => {
      const { material } = object as Partial<Mesh>;
      for (const each of Array.isArray(material) ? material : material ? [material] : [])
        materials.set(each.name, (each as Partial<MeshStandardMaterial>).color?.getHexString() ?? "");
    });
    expect([...materials.keys()].sort()).toEqual(["hair", "ink", "nose", "pants", "shirt", "shoes", "skin"]);
    expect(new Set(materials.values()).size, "cada material con su color").toBe(materials.size);
    const wears: Record<string, string[]> = {
      chest: ["shirt"],
      "shoulder-left": ["shirt"],
      "upper-arm-right": ["shirt"],
      "forearm-left": ["skin"],
      "hand-right": ["skin"],
      "mitten-right": ["skin"],
      "finger-0": ["skin"],
      neck: ["skin"],
      pelvis: ["pants"],
      "thigh-left": ["pants"],
      "shin-right": ["pants", "shoes"],
      head: ["hair", "skin"],
      "eye-left": ["ink"],
      nose: ["nose"],
    };
    for (const [name, expected] of Object.entries(wears))
      expect(materialsOf(part(name)), `ERROR: «${name}» no lleva ${expected.join(" y ")}. CÓMO: ${REGENERATE}`).toEqual(
        expected,
      );
    // the hair on the back and the top of the head, the face in front; the sneakers at the bottom of the shin
    const head = part("head");
    expect(centerOf(head, "hair").z).toBeLessThan(centerOf(head, "skin").z);
    expect(centerOf(head, "hair").y).toBeGreaterThan(centerOf(head, "skin").y);
    const shin = part("shin-right");
    expect(centerOf(shin, "shoes").y).toBeLessThan(centerOf(shin, "pants").y - 0.2);
  });
});

/** The material names of a node's own surface (its mesh, or the meshes glTF split it into by material). */
function materialsOf(node: Object3D): string[] {
  return [...new Set(ownMeshes(node).map((mesh) => (mesh.material as { name: string }).name))].sort();
}

/** A node's own meshes: itself, or its children made from its mesh's primitives (not the parts hung from it). */
function ownMeshes(node: Object3D): Mesh[] {
  if ((node as Mesh).isMesh) return [node as Mesh];
  return node.children.filter((child) => (child as Mesh).isMesh && child.userData.name === undefined) as Mesh[];
}

/** The world center of the part of a node's surface in one material. */
function centerOf(node: Object3D, material: string): Vector3 {
  const box = new Box3();
  for (const mesh of ownMeshes(node))
    if ((mesh.material as { name: string }).name === material) box.expandByObject(mesh);
  return box.getCenter(new Vector3());
}
