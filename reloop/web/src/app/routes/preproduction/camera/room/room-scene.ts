/**
 * The camera viewer's room, without a renderer (`room-stage.ts` draws it): the place of each shot (`place-<lugar>.glb`,
 * loaded before the viewer opens, `baked-room.ts`), the furniture the engine gives the shot (`furniture.ts`), the
 * realistic props that loaded (`room-props.ts`: the alarm clock) and the painted mannequin (`mannequin.ts`) under two simple warm lights, with a soft shadow on the floor.
 *
 * Its life, on the stage's clock: the plant, the dust, the lamp's glow, the screens and the steam (`baked-room.ts`), and
 * the mannequin's breathing (its chest's node widens: the head and the hands, on other nodes, stay where `body.ts` puts
 * them) and blinking. With reduced motion the clock stays at 0 and nothing moves by itself.
 */
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Scene,
  Vector3,
  type Object3D,
} from "three";
import { createMannequin, MANNEQUIN_NODES } from "../mannequin.ts";
import type { ShotPlan, ShotPose } from "../shot-plan.ts";
import { ROOM_LIFE, createBakedRoom, floatingPoints, softSpot, type BakedRoom, type RoomClock } from "./baked-room.ts";
import { createFurniture } from "./furniture.ts";
import { createRoomProps } from "./room-props.ts";
import { placeOf, type Place, type PropName } from "./room-places.ts";

/** Breathing (the chest widens a little) and blinking. */
const BREATH = { seconds: 4.2, widen: 0.018 } as const;
const BLINK = { every: 3.6, length: 0.13 } as const;
/** The soft shadow under the person: its size, color and how dark. */
const PERSON_SHADOW = { size: 0.85, color: 0x4a3a2c, opacity: 0.32 } as const;
/**
 * The light on the person (the room's is baked; the person moves, so it gets two lights of its own), warm like the
 * room's: the sky's, the floor's bounce and the sun's, from the window.
 */
const PERSON_LIGHT = { sky: 0xfff6ea, ground: 0xc9a884, hemisphere: 2.1, sun: 0xffe2c2, direct: 1.5 } as const;
const SUN_FROM = new Vector3(1, 0.5, -0.42).normalize();

/** The models the room is made of, already loaded (`load-camera-stage.ts`). */
export interface RoomModels {
  mannequin: Object3D;
  furniture: Object3D;
  places: ReadonlyMap<Place, Object3D>;
  /** The realistic props the shots use that loaded (one that did not is simply not there). */
  props: ReadonlyMap<PropName, Object3D>;
}

/** The room and how to show each shot in it. */
export interface RoomScene {
  scene: Scene;
  showShot(plan: ShotPlan): void;
  /** Puts the person as they are at one instant, and the room's life at `seconds` of the stage's clock. */
  place(pose: ShotPose, seconds: number): void;
  /** How much of the dust to draw (the lower quality tiers use less). */
  setDust(share: number): void;
  dispose(): void;
}

/**
 * Builds the room.
 *
 * @param models the mannequin, the furniture and the places the shots use.
 * @param options whether it moves by itself (false with reduced motion) and the held object's color.
 * @returns the room.
 * @throws when the mannequin or the furniture is not the one this code was written for (an old or broken GLB).
 */
export function createRoomScene(models: RoomModels, options: { motion: boolean; heldColor: number }): RoomScene {
  const clock: RoomClock = { value: 0 };
  const scene = new Scene();
  const sky = new HemisphereLight(PERSON_LIGHT.sky, PERSON_LIGHT.ground, PERSON_LIGHT.hemisphere);
  const sun = new DirectionalLight(PERSON_LIGHT.sun, PERSON_LIGHT.direct);
  sun.position.copy(SUN_FROM).multiplyScalar(5);
  scene.add(sky, sun);

  const furniture = createFurniture(models.furniture, clock);
  scene.add(furniture.root);
  const props = createRoomProps(models.props, clock);
  scene.add(props.root);
  const person = createMannequin(models.mannequin, { object: options.heldColor });
  scene.add(person.root);
  const chest = person.root.getObjectByName(MANNEQUIN_NODES.chest);
  const eyes = ["eye-left", "eye-right"].map((name) => person.root.getObjectByName(name));
  const shadowTexture = softSpot(PERSON_SHADOW.color);
  const shadow = new Mesh(
    new PlaneGeometry(PERSON_SHADOW.size, PERSON_SHADOW.size * 0.8).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      map: shadowTexture,
      color: new Color(0xffffff),
      transparent: true,
      opacity: PERSON_SHADOW.opacity,
      depthWrite: false,
    }),
  );
  shadow.name = "person-shadow";
  shadow.position.y = 0.004;
  person.root.add(shadow);

  let dust = 1;
  let room: { place: Place; baked: BakedRoom } | null = null;
  let steam: ReturnType<typeof floatingPoints> | null = null;
  const useRoom = (place: Place) => {
    const model = models.places.get(place);
    if (!model)
      throw new Error(
        `room-scene:showShot falta el lugar «${place}»: el visor carga los lugares de sus tomas antes de abrir (load-camera-stage.ts)`,
      );
    room?.baked.dispose();
    room?.baked.root.removeFromParent();
    const baked = createBakedRoom(model, clock, dust);
    baked.root.name = `room-${place}`;
    scene.add(baked.root);
    room = { place, baked };
  };
  const useSteam = (plan: ShotPlan) => {
    steam?.removeFromParent();
    steam?.geometry.dispose();
    steam?.material.dispose();
    steam = null;
    const mug = plan.props.desk ? furniture.root.getObjectByName("anchor-mug") : null;
    if (!mug) return;
    furniture.root.updateMatrixWorld(true);
    steam = floatingPoints({
      count: ROOM_LIFE.steam.count,
      center: mug.getWorldPosition(new Vector3()),
      spread: [0.04, 0.01, 0.04],
      color: ROOM_LIFE.steam.color,
      size: ROOM_LIFE.steam.size,
      rise: true,
      clock,
    });
    steam.name = "steam";
    scene.add(steam);
  };

  return {
    scene,
    showShot(plan) {
      const place = placeOf(plan);
      if (room?.place !== place) useRoom(place);
      furniture.show(plan.props);
      props.show(plan.props);
      useSteam(plan);
    },
    place(pose, seconds) {
      const time = options.motion ? seconds : 0;
      clock.value = time;
      person.pose(pose.subject);
      // seated, the shadow is the seat's
      shadow.visible = !pose.subject.seated;
      const breath = options.motion ? 0.5 + 0.5 * Math.sin((time * 2 * Math.PI) / BREATH.seconds) : 0;
      chest?.scale.set(1 + BREATH.widen * breath, 1, 1 + BREATH.widen * 1.3 * breath);
      const blinking = options.motion && time % BLINK.every < BLINK.length && time > BLINK.length;
      for (const eye of eyes) if (eye) eye.visible = !blinking;
      room?.baked.animate(time);
    },
    setDust(share) {
      if (share === dust) return;
      dust = share;
      if (room) useRoom(room.place);
    },
    dispose() {
      room?.baked.dispose();
      furniture.dispose();
      props.dispose();
      steam?.geometry.dispose();
      steam?.material.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      shadowTexture.dispose();
      person.root.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
      });
      scene.clear();
    },
  };
}
