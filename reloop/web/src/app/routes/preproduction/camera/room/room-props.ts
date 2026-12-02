/**
 * The realistic props of the camera viewer's room (`prop-*.glb`, `reloop/blender/simready.py`): baked like the
 * furniture (one unlit material, the room's light in its texture), one node per pose, each shown only when the shot has
 * the prop and put on the desk where the engine says (`plan.props`). A prop whose file did not load is simply not
 * there: the room goes on without it.
 */
import { Box3, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Object3D } from "three";
import type { AlarmClockPose, StageProps } from "../shot-plan.ts";
import { bake, softSpot, type RoomClock } from "./baked-room.ts";
import { REGENERATE_PROPS } from "./place-models.ts";
import { PROP_MODELS, propNode, type PropName } from "./room-places.ts";

/** The soft shadow under each pose: its color, how dark, how much wider than the prop and how far over the desk. */
const SHADOW = { color: 0x4a3a2c, opacity: 0.45, grow: 1.35, lift: 0.0015 } as const;

/** The props in the scene. */
export interface RoomProps {
  root: Object3D;
  /** Shows a shot's props, where the engine puts them. */
  show(props: StageProps): void;
  dispose(): void;
}

/** Where the engine puts each prop in a shot, and in which pose, or null when the shot does not have it. */
const placementOf: Record<
  PropName,
  (props: StageProps) => { position: readonly number[]; pose: AlarmClockPose } | null
> = {
  alarmClock: (props) => props.alarmClock,
};

/**
 * Prepares the props that loaded.
 *
 * @param models each loaded `prop-*.glb` (templates: copied here, their geometry shared and never changed).
 * @param clock the stage's clock.
 * @returns the props.
 * @throws when a model is not the one this code was written for (an old or broken GLB).
 */
export function createRoomProps(models: ReadonlyMap<PropName, Object3D>, clock: RoomClock): RoomProps {
  const root = new Group();
  root.name = "props";
  const owned: { dispose(): void }[] = [];
  const shadowTexture = softSpot(SHADOW.color);
  const shadowMaterial = new MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: SHADOW.opacity,
    depthWrite: false,
  });
  const shadowGeometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  owned.push(shadowTexture, shadowMaterial, shadowGeometry);
  const poses = new Map<PropName, Map<AlarmClockPose, Object3D>>();
  for (const [prop, model] of models) {
    const { path, poses: names } = PROP_MODELS[prop];
    const copy = model.clone(true);
    owned.push(...bake(copy, clock, path));
    root.add(copy);
    const byPose = new Map<AlarmClockPose, Object3D>();
    for (const pose of names) {
      const node = copy.getObjectByName(propNode(prop, pose));
      if (!node)
        throw new Error(`room-props:createRoomProps ${path} no tiene «${propNode(prop, pose)}»: ${REGENERATE_PROPS}`);
      node.visible = false;
      // its contact shadow on the desk: its footprint, a little wider (the desk's light was baked without it)
      node.updateMatrixWorld(true);
      const bounds = new Box3().setFromObject(node);
      const size = bounds.getSize(new Vector3());
      const middle = bounds.getCenter(new Vector3());
      const shadow = new Mesh(shadowGeometry, shadowMaterial);
      shadow.name = `${propNode(prop, pose)}-shadow`;
      shadow.scale.set(size.x * SHADOW.grow, 1, size.z * SHADOW.grow);
      shadow.position.set(middle.x, SHADOW.lift, middle.z);
      node.add(shadow);
      byPose.set(pose, node);
    }
    poses.set(prop, byPose);
  }

  return {
    root,
    show(props) {
      for (const [prop, byPose] of poses) {
        for (const node of byPose.values()) node.visible = false;
        const placement = placementOf[prop](props);
        const node = placement && byPose.get(placement.pose);
        if (!placement || !node) continue;
        const [x, y, z] = placement.position;
        node.position.set(x!, y!, z!);
        node.visible = true;
      }
    },
    dispose() {
      for (const each of owned) each.dispose();
      root.clear();
    },
  };
}
