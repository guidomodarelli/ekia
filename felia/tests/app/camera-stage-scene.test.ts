/**
 * The camera viewer's 3D scene (Three.js, without a renderer: it runs in jsdom): the set, the mannequin, the phone with
 * its frame and the paths of each shot. What it creates is given back: changing the shot frees the props and paths of
 * the one before, and closing the viewer frees every geometry and material, so opening and closing it many times
 * does not keep memory (Guido, 30/11/2026: «liberá todo al cerrar»).
 */
import type { BufferGeometry, Material, Mesh, Object3D } from "three";
import { describe, expect, it } from "vitest";
import { planShot, poseAt } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { createStageScene, type StagePalette } from "../../web/src/app/routes/preproduction/camera/stage-scene.ts";

const PALETTE: StagePalette = {
  background: 0xffffff,
  grid: 0xe5e5e5,
  wall: 0xa3a3a3,
  body: 0x8a8a8a,
  ink: 0x262626,
  accent: 0x6c58e6,
  prop: 0xd4d4d4,
};
const context = { text: "Esto que te voy a contar cambia cómo grabás", wordsPerSecond: 2.5 };

/** Every geometry and material under `root`, each one once. */
function resourcesOf(root: Object3D): { geometries: Set<BufferGeometry>; materials: Set<Material> } {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  root.traverse((object) => {
    const { geometry, material } = object as Partial<Mesh>;
    if (geometry) geometries.add(geometry);
    for (const each of Array.isArray(material) ? material : material ? [material] : []) materials.add(each);
  });
  return { geometries, materials };
}

/** Counts the `dispose` of each resource. */
function watchDisposal(resources: { geometries: Set<BufferGeometry>; materials: Set<Material> }) {
  const disposed = new Set<BufferGeometry | Material>();
  for (const resource of [...resources.geometries, ...resources.materials])
    resource.addEventListener("dispose", () => disposed.add(resource));
  return disposed;
}

describe("the stage scene", () => {
  it("builds the set, the mannequin and the phone, and each shot's props", () => {
    const stage = createStageScene(PALETTE);
    const seated = planShot({ postura: "sentado", gesto: "escribe", plano: "detalle", angulo: "cenital" }, context);
    stage.showShot(seated);
    stage.place(poseAt(seated, 1), seated);
    expect(stage.scene.getObjectByName("mannequin")).toBeTruthy();
    expect(stage.scene.getObjectByName("phone")).toBeTruthy();
    expect(stage.scene.getObjectByName("seat")).toBeTruthy();
    expect(stage.scene.getObjectByName("desk")).toBeTruthy();
    expect(stage.scene.getObjectByName("notebook")).toBeTruthy();
    expect(stage.scene.getObjectByName("screen")).toBeUndefined();
    stage.dispose();
  });

  it("a new shot frees the props and paths of the one before", () => {
    const stage = createStageScene(PALETTE);
    const seated = planShot({ postura: "sentado", movimiento: "orbita" }, context);
    stage.showShot(seated);
    const shotObjects = stage.scene.getObjectByName("shot")!;
    const disposed = watchDisposal(resourcesOf(shotObjects));
    expect(disposed.size).toBe(0);
    const sizeBefore = resourcesOf(shotObjects).geometries.size;
    expect(sizeBefore).toBeGreaterThan(0);

    stage.showShot(planShot({ plano: "pantalla" }, context));
    expect(disposed.size).toBeGreaterThan(sizeBefore);
    expect(stage.scene.getObjectByName("seat")).toBeUndefined();
    expect(stage.scene.getObjectByName("screen")).toBeTruthy();
    stage.dispose();
  });

  it("closing frees every geometry and material it made", () => {
    const stage = createStageScene(PALETTE);
    const walk = planShot({ movimiento: "camina_hacia_camara", gesto: "muestra_objeto" }, context);
    stage.showShot(walk);
    stage.place(poseAt(walk, 0.5), walk);
    const resources = resourcesOf(stage.scene);
    expect(resources.geometries.size).toBeGreaterThan(10);
    expect(resources.materials.size).toBeGreaterThan(3);
    const disposed = watchDisposal(resources);

    stage.dispose();

    expect(disposed.size).toBe(resources.geometries.size + resources.materials.size);
    expect(stage.scene.children).toHaveLength(0);
  });
});
