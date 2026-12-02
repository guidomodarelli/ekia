/**
 * The camera viewer's room (`room/room-scene.ts`, without a renderer: it runs in jsdom), with the real models: the
 * places it was given (the viewer loads the ones its shots use before it opens), the furniture, the alarm clock and the
 * painted mannequin. Each shot goes to its room and its furniture, with the clock on the desk only when it names one; the mannequin's head and hands land where the engine computed
 * them while it breathes and blinks (the framing depends on it); and with reduced motion nothing moves by itself.
 */
import { Vector3, type Object3D, type Sprite } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { planShot, poseAt, type ShotPlan } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { createRoomScene, type RoomScene } from "../../web/src/app/routes/preproduction/camera/room/room-scene.ts";
import {
  FURNITURE_MODEL_PATH,
  PROP_MODELS,
  placeModelPath,
  propNode,
  type Place,
  type PropName,
} from "../../web/src/app/routes/preproduction/camera/room/room-places.ts";
import { readMannequinModel } from "./mannequin-model-file.ts";
import { readRoomModel } from "./room-model-files.ts";

const context = { text: "Esto que te voy a contar cambia cómo grabás", wordsPerSecond: 2.5 };
let models: {
  mannequin: Object3D;
  furniture: Object3D;
  places: Map<Place, Object3D>;
  props: Map<PropName, Object3D>;
};

beforeAll(async () => {
  const [mannequin, furniture, living, open, study, clock] = await Promise.all([
    readMannequinModel(),
    readRoomModel(FURNITURE_MODEL_PATH),
    readRoomModel(placeModelPath("living")),
    readRoomModel(placeModelPath("abierto")),
    readRoomModel(placeModelPath("estudio")),
    readRoomModel(PROP_MODELS.alarmClock.path),
  ]);
  models = {
    mannequin,
    furniture,
    places: new Map<Place, Object3D>([
      ["living", living],
      ["abierto", open],
      ["estudio", study],
    ]),
    props: new Map<PropName, Object3D>([["alarmClock", clock]]),
  };
});

const seatedOnTheArmchair = () =>
  planShot({ postura: "sentado", lugar: "en el sillón", gesto: "levanta_mano" }, context);
const walkingIn = () => planShot({ movimiento: "camina_hacia_camara", postura: "caminando" }, context);
const named = (room: RoomScene, name: string) => room.scene.getObjectByName(name);
const worldOf = (room: RoomScene, name: string) => named(room, name)!.getWorldPosition(new Vector3());

describe("the camera viewer's room", () => {
  it("puts each shot in its room, with its furniture", () => {
    const room = createRoomScene(models, { motion: true, heldColor: 0xd4d4d4 });
    room.showShot(seatedOnTheArmchair());
    expect([named(room, "room-living")?.visible, named(room, "furniture-armchair")?.visible]).toEqual([true, true]);
    room.showShot(walkingIn());
    expect(named(room, "room-living")?.parent).toBeFalsy();
    expect([named(room, "room-abierto")?.visible, named(room, "furniture-armchair")?.visible]).toEqual([true, false]);
    room.dispose();
  });

  it("puts the alarm clock on the desk where the engine says, in its pose, only in the shots that name a clock", () => {
    const room = createRoomScene(models, { motion: true, heldColor: 0xd4d4d4 });
    const stopwatch = {
      plano: "detalle",
      postura: "sentado",
      lugar: "escritorio",
      accion: "el cronómetro sobre la mesa",
    } as const;
    const fromAbove = planShot({ ...stopwatch, angulo: "cenital" }, context);
    room.showShot(fromAbove);
    room.scene.updateMatrixWorld(true);
    const lying = named(room, propNode("alarmClock", "lying"))!;
    const standing = named(room, propNode("alarmClock", "standing"))!;
    expect([lying.visible, standing.visible]).toEqual([true, false]);
    worldOf(room, propNode("alarmClock", "lying"))
      .toArray()
      .forEach((value, axis) => expect(value).toBeCloseTo(fromAbove.props.alarmClock!.position[axis]!, 6));
    // its face, where the engine framed it
    worldOf(room, `${propNode("alarmClock", "lying")}-face`)
      .toArray()
      .forEach((value, axis) => expect(value).toBeCloseTo(fromAbove.props.alarmClock!.face[axis]!, 2));
    room.showShot(planShot({ ...stopwatch, angulo: "frontal" }, context));
    expect([lying.visible, standing.visible]).toEqual([false, true]);
    room.showShot(planShot({ postura: "sentado", gesto: "escribe" }, context));
    expect([lying.visible, standing.visible]).toEqual([false, false]);
    room.dispose();
  });

  it("goes on without the alarm clock when its file did not load", () => {
    const room = createRoomScene({ ...models, props: new Map() }, { motion: true, heldColor: 0xd4d4d4 });
    const fromAbove = planShot(
      { plano: "detalle", angulo: "cenital", postura: "sentado", accion: "el reloj sobre la mesa" },
      context,
    );
    expect(() => room.showShot(fromAbove)).not.toThrow();
    expect(named(room, propNode("alarmClock", "lying"))).toBeFalsy();
    expect(named(room, "furniture-desk")?.visible).toBe(true);
    room.dispose();
  });

  it("says which room it lacks, when a shot's was not loaded", () => {
    const room = createRoomScene(
      { ...models, places: new Map([...models.places].filter(([place]) => place !== "estudio")) },
      { motion: true, heldColor: 0xd4d4d4 },
    );
    expect(() => room.showShot(planShot({ postura: "sentado", gesto: "escribe" }, context))).toThrow(/estudio/);
    room.dispose();
  });

  it("keeps the head and the hands where the engine computed them while the mannequin breathes and blinks", () => {
    const room = createRoomScene(models, { motion: true, heldColor: 0xd4d4d4 });
    for (const plan of [seatedOnTheArmchair(), walkingIn()] as ShotPlan[]) {
      room.showShot(plan);
      for (const [time, seconds] of [
        [0.3, 0.7],
        [plan.seconds / 2, 2.15],
        [plan.seconds - 0.1, 3.61],
      ] as const) {
        const pose = poseAt(plan, time);
        room.place(pose, seconds);
        room.scene.updateMatrixWorld(true);
        expect(worldOf(room, "head").distanceTo(new Vector3(...pose.subject.head))).toBeLessThan(1e-4);
        expect(worldOf(room, "hand-left").distanceTo(new Vector3(...pose.subject.leftHand))).toBeLessThan(1e-4);
        expect(worldOf(room, "hand-right").distanceTo(new Vector3(...pose.subject.rightHand))).toBeLessThan(1e-4);
      }
    }
    // it breathes: the chest widens at some instant
    room.place(poseAt(walkingIn(), 0), 1.05);
    expect(named(room, "chest")!.scale.x).toBeGreaterThan(1.005);
    room.dispose();
  });

  it("with reduced motion, nothing moves by itself: no breathing, no blinking, the lamp's glow still", () => {
    const room = createRoomScene(models, { motion: false, heldColor: 0xd4d4d4 });
    room.showShot(seatedOnTheArmchair());
    const pose = poseAt(seatedOnTheArmchair(), 1);
    const glow = () => (named(room, "lamp-glow") as Sprite).material.opacity;
    room.place(pose, 0);
    const still = glow();
    for (const seconds of [1.05, 3.6, 7.3]) {
      room.place(pose, seconds);
      expect(named(room, "chest")!.scale.toArray()).toEqual([1, 1, 1]);
      expect(["eye-left", "eye-right"].map((eye) => named(room, eye)!.visible)).toEqual([true, true]);
      expect(glow()).toBe(still);
    }
    room.dispose();
  });
});
