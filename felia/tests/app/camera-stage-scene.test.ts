/**
 * The camera viewer's 3D scene (Three.js, without a renderer: it runs in jsdom): the set, the mannequin, the phone with
 * its frame and the paths of each shot. What it creates is given back: changing the shot frees the props and paths of
 * the one before, and closing the viewer frees every geometry and material, so opening and closing it many times
 * does not keep memory (Guido, 30/11/2026: «liberá todo al cerrar»).
 */
import { Box3, Vector3, type BufferGeometry, type Material, type Mesh, type Object3D } from "three";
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
    stage.place(poseAt(seated, 1));
    expect(stage.scene.getObjectByName("mannequin")).toBeTruthy();
    expect(stage.scene.getObjectByName("phone")).toBeTruthy();
    expect(stage.scene.getObjectByName("seat")).toBeTruthy();
    expect(stage.scene.getObjectByName("desk")).toBeTruthy();
    expect(stage.scene.getObjectByName("notebook")).toBeTruthy();
    expect(stage.scene.getObjectByName("stand")).toBeTruthy();
    expect(stage.scene.getObjectByName("phone-holder")!.visible).toBe(false);
    expect(stage.scene.getObjectByName("screen")).toBeUndefined();
    stage.dispose();
  });

  it("shows a selfie stick from the mannequin's hand out of reach, someone's hand only to orbit, nothing in a selfie", () => {
    const stage = createStageScene(PALETTE);
    const visible = (name: string) => stage.scene.getObjectByName(name)!.visible;
    const onAStick = planShot({ plano: "medio_corto", movimiento: "en_mano" }, context);
    stage.showShot(onAStick);
    stage.place(poseAt(onAStick, 1));
    expect([visible("selfie-stick"), visible("phone-holder")]).toEqual([true, false]);
    expect(stage.scene.getObjectByName("stand")).toBeUndefined();
    // the stick goes from the mannequin's left hand to the phone
    stage.scene.updateMatrixWorld(true);
    const stick = new Box3().setFromObject(stage.scene.getObjectByName("selfie-stick")!);
    const pose = poseAt(onAStick, 1);
    for (const end of [pose.stick!.hand, pose.stick!.tip])
      expect(stick.distanceToPoint(new Vector3(end[0], end[1], end[2]))).toBeLessThan(0.02);

    const orbit = planShot({ plano: "medio_corto", movimiento: "orbita" }, context);
    stage.showShot(orbit);
    stage.place(poseAt(orbit, 1));
    expect([visible("selfie-stick"), visible("phone-holder")]).toEqual([false, true]);
    const selfie = planShot({ plano: "primer_plano", movimiento: "en_mano" }, context);
    stage.showShot(selfie);
    stage.place(poseAt(selfie, 1));
    expect([visible("selfie-stick"), visible("phone-holder")]).toEqual([false, false]);
    stage.dispose();
  });

  it("the mannequin has a face at the front of its head and an adult's proportions", () => {
    const stage = createStageScene(PALETTE);
    const standing = planShot({}, context);
    stage.showShot(standing);
    stage.place(poseAt(standing, 0));
    stage.scene.updateMatrixWorld(true);
    const boxOf = (name: string) => new Box3().setFromObject(stage.scene.getObjectByName(name)!);
    const body = boxOf("mannequin");
    const head = boxOf("head");
    const headHeight = head.max.y - head.min.y;
    expect((body.max.y - body.min.y) / headHeight).toBeGreaterThan(7);
    expect((body.max.y - body.min.y) / headHeight).toBeLessThan(8);
    const shoulders = boxOf("shoulder-left").union(boxOf("shoulder-right"));
    expect((shoulders.max.x - shoulders.min.x) / headHeight).toBeGreaterThan(1.8);
    expect((shoulders.max.x - shoulders.min.x) / headHeight).toBeLessThan(2.2);
    const neck = boxOf("neck");
    expect(head.min.y - shoulders.max.y).toBeGreaterThan(0.02); // a neck shows between the chin and the shoulders
    expect(neck.max.y).toBeGreaterThan(head.min.y);

    // two eyes on the front of the face: looking toward +Z, and toward +X once turned a quarter
    const eyes = stage.scene.getObjectsByProperty("name", "eye");
    expect(eyes).toHaveLength(2);
    const headCenter = head.getCenter(new Vector3());
    for (const eye of eyes) expect(eye.getWorldPosition(new Vector3()).z - headCenter.z).toBeGreaterThan(0.05);
    const turned = { ...poseAt(standing, 0) };
    stage.place({ ...turned, subject: { ...turned.subject, yaw: Math.PI / 2 } });
    stage.scene.updateMatrixWorld(true);
    for (const eye of eyes) expect(eye.getWorldPosition(new Vector3()).x - headCenter.x).toBeGreaterThan(0.05);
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
    stage.place(poseAt(walk, 0.5));
    const resources = resourcesOf(stage.scene);
    expect(resources.geometries.size).toBeGreaterThan(10);
    expect(resources.materials.size).toBeGreaterThan(3);
    const disposed = watchDisposal(resources);

    stage.dispose();

    expect(disposed.size).toBe(resources.geometries.size + resources.materials.size);
    expect(stage.scene.children).toHaveLength(0);
  });
});
