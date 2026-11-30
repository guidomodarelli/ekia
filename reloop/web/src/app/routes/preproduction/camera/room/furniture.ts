/**
 * The furniture of the camera viewer's room (`furniture.glb`, `reloop/blender/diorama.py`): one baked node per piece,
 * each shown only when the shot has it and put where the engine says (`plan.props`).
 */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D } from "three";
import type { StageProps } from "../shot-plan.ts";
import { bake, softSpot, type RoomClock } from "./baked-room.ts";
import { FURNITURE_NODES } from "./room-places.ts";

const REGENERATE = "regeneralo con reloop/blender/diorama.py -- --only muebles";
/** The soft shadow under each piece: its color, how dark and how far over the floor (against flickering). */
const SHADOW = { color: 0x4a3a2c, opacity: 0.38, lift: 0.004 } as const;
/** Each piece's shadow: its width and depth on the floor, and how far its origin is over the floor. */
const SHADOWS = {
  armchair: [1.25, 1.15, 0],
  chair: [0.7, 0.65, 0],
  desk: [1.45, 0.85, 0.75],
} as const;

/** The furniture in the scene. */
export interface Furniture {
  root: Object3D;
  /** Shows a shot's pieces, where the engine puts them. */
  show(props: StageProps): void;
  dispose(): void;
}

/** Shows a piece where the engine puts it, turned `yaw` about the vertical. */
function put(object: Object3D, [x, y, z]: readonly number[], yaw = 0): void {
  object.visible = true;
  object.position.set(x!, y!, z!);
  object.rotation.set(0, yaw, 0);
}

/**
 * Prepares the furniture.
 *
 * @param model the loaded `furniture.glb` (a template: copied here, its geometry shared and never changed).
 * @param clock the stage's clock (the screens flicker).
 * @returns the furniture.
 */
export function createFurniture(model: Object3D, clock: RoomClock): Furniture {
  const root = new Group();
  root.name = "furniture";
  const copy = model.clone(true);
  const owned = bake(copy, clock, "furniture.glb");
  root.add(copy);
  const piece = (name: string): Object3D => {
    const found = copy.getObjectByName(name);
    if (!found) throw new Error(`furniture:createFurniture furniture.glb no tiene «${name}»: ${REGENERATE}`);
    return found;
  };
  const pieces = Object.fromEntries(Object.entries(FURNITURE_NODES).map(([key, name]) => [key, piece(name)])) as Record<
    keyof typeof FURNITURE_NODES,
    Object3D
  >;
  // each piece gets a soft shadow on the floor (the room's light was baked without the furniture)
  const shadowTexture = softSpot(SHADOW.color);
  const shadowMaterial = new MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: SHADOW.opacity,
    depthWrite: false,
  });
  const shadowGeometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  owned.push(shadowTexture, shadowMaterial, shadowGeometry);
  for (const [key, [width, depth, below]] of Object.entries(SHADOWS)) {
    const shadow = new Mesh(shadowGeometry, shadowMaterial);
    shadow.name = `${FURNITURE_NODES[key as keyof typeof SHADOWS]}-shadow`;
    shadow.scale.set(width, 1, depth);
    shadow.position.y = SHADOW.lift - below;
    pieces[key as keyof typeof SHADOWS].add(shadow);
  }

  return {
    root,
    show(props) {
      for (const each of Object.values(pieces)) each.visible = false;
      if (props.seat) put(props.seat.kind === "sillon" ? pieces.armchair : pieces.chair, props.seat.position);
      if (props.desk) put(pieces.desk, props.desk.center);
      if (props.notebook) put(pieces.notebook, props.notebook.center);
      if (props.screen?.base === "laptop") put(pieces.laptop, props.screen.center, props.screen.yaw);
      if (props.screen?.base === "stand") {
        const { center, size, yaw } = props.screen;
        put(pieces.screen, center, yaw);
        put(pieces.screenPole, [center[0], 0, center[2]], yaw);
        // the pole is a meter in the model: up to the screen's bottom
        pieces.screenPole.scale.set(1, center[1] - size[1] / 2, 1);
      }
    },
    dispose() {
      for (const each of owned) each.dispose();
      root.clear();
    },
  };
}
