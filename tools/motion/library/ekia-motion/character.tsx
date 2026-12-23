/** The skeleton of a character: breathing, face, and arms that reach wherever the object is. Its shape comes from a `Look`. */
import { useMemo, useRef, type ComponentType, type Ref } from "react";
import * as THREE from "three";
import { person } from "./person";
import { useDrawing } from "./pieces";
import { useMovie } from "./stage";

type Vec = readonly number[];
export type Mouth = "neutral" | "smile" | "grin" | "sad" | "effort" | "small";
export interface Pose {
  position?: Vec; yaw?: number; lean?: number; twist?: number; sway?: number;
  headYaw?: number; headPitch?: number; headRoll?: number; shoulders?: number; crouch?: number;
  /** Hands in scene space. Without a value they hang at the sides. */
  right?: Vec; left?: Vec; rightRest?: number; leftRest?: number; pointRight?: number; pointLeft?: number;
  /** Where the tip of the hand points when it does not follow the forearm. */
  aimRight?: Vec; aimLeft?: Vec;
  brow?: number; mouth?: Mouth; gaze?: readonly [number, number]; squint?: number;
}

/** What the face shows at an instant: it is redrawn only when one of these changes. */
export interface Expression { brow: number; mouth: Mouth; gaze: readonly number[]; /** 1 = open eyes, 0 = closed. */ openness: number }

/** Measures of a body, in world units. The defaults are those of the person. */
export interface Build {
  /** Length of the arm down to the elbow, and from there to the hand. */
  upper: number; fore: number;
  /** Shoulder from the hip: to the side and up. */
  shoulder: readonly [number, number];
  /** Height of the hip above the floor, of the neck above the hip and of the middle of the head above the neck. */
  hip: number; neck: number; head: number;
  /** Resting hand from the hip: to the side and up. */
  rest: readonly [number, number];
  /** How much it rises and falls when it hovers instead of standing. */
  hover: number;
}
export const PERSON_BUILD: Build = { upper: 0.36, fore: 0.42, shoulder: [0.44, 0.5], hip: 0.62, neck: 0.66, head: 0.42, rest: [0.53, -0.2], hover: 0 };

/** Everything that makes a character look like someone. The skeleton moves these pieces and gives them no shape. */
export interface Look {
  build?: Partial<Build>;
  /** Head, centered on its middle; torso, with its origin on the hip. */
  Head: ComponentType; Torso: ComponentType;
  /** Leg with its origin on the floor. Without it the character has no legs. */
  Leg?: ComponentType<SideProps>;
  /** Pieces of the arm, from their joint downwards along -Y. `finger` is the one that stretches to point. */
  UpperArm: ComponentType<SideProps>; Forearm: ComponentType<SideProps>; Hand: ComponentType<SideProps & { finger: Ref<THREE.Mesh> }>;
  face: {
    /** Pixels of the drawing, and size and place of its plane from the middle of the head. */
    pixels: readonly [number, number]; size: readonly [number, number]; position: readonly [number, number, number];
    draw(context: CanvasRenderingContext2D, expression: Expression): void;
    /** The face gives light, like a screen. */
    glow?: number;
  };
}
/** -1 = the character's right (left of the screen); 1 = its left. */
export interface SideProps { side: number }

const SIDES = [-1, 1];
const BLINK_SECONDS = 0.13;
/** Blinks at irregular intervals, always the same ones. */
const BLINKS = Array.from({ length: 24 }, (_, i) => 1.1 + i * 2.05 + Math.sin(i * 7.3) * 0.45);

const scratch = { matrix: new THREE.Matrix4(), axisX: new THREE.Vector3(), axisY: new THREE.Vector3(), axisZ: new THREE.Vector3() };
/** Places a piece that starts at `from` and runs along -Y to `to`, with its front looking at `facing`. */
function orient(part: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, facing: THREE.Vector3) {
  const { matrix, axisX, axisY, axisZ } = scratch;
  axisY.copy(from).sub(to).normalize();
  axisX.crossVectors(axisY, facing);
  if (axisX.lengthSq() < 1e-4) axisX.set(1, 0, 0);
  axisX.normalize(); axisZ.crossVectors(axisX, axisY);
  part.position.copy(from);
  part.quaternion.setFromRotationMatrix(matrix.makeBasis(axisX, axisY, axisZ));
}

export function Character({ pose, look = person }: { pose: (time: number) => Pose; look?: Look }) {
  const { Head, Torso, Leg, UpperArm, Forearm, Hand, face: { pixels, size, position, draw, glow } } = look;
  const { upper, fore, shoulder: [shoulderX, shoulderY], hip, neck, head: headMiddle, rest: [restX, restY], hover } = { ...PERSON_BUILD, ...look.build };
  const root = useRef<THREE.Group>(null!), torso = useRef<THREE.Group>(null!), head = useRef<THREE.Group>(null!);
  const legs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const arms = [0, 1].map(() => ({ upper: useRef<THREE.Group>(null!), fore: useRef<THREE.Group>(null!),
    hand: useRef<THREE.Group>(null!), finger: useRef<THREE.Mesh>(null!) }));
  const holder = useRef<THREE.Group>(null!);
  const face = useDrawing(pixels[0], pixels[1], () => {}, true), faceKey = useRef("");
  const temp = useMemo(() => Array.from({ length: 8 }, () => new THREE.Vector3()), []);

  useMovie((time) => {
    let ancestor: THREE.Object3D | null = holder.current;
    while (ancestor) { if (!ancestor.visible) return; ancestor = ancestor.parent; }
    const now = pose(time), breath = Math.sin(time * 2.1);
    const crouch = now.crouch ?? 0, shoulders = now.shoulders ?? 0;
    root.current.position.fromArray((now.position ?? [0, 0, 0]) as number[]);
    root.current.rotation.y = now.yaw ?? 0;
    torso.current.position.set((now.sway ?? 0) + Math.sin(time * 0.9) * 0.008, hip - crouch + breath * 0.004 + Math.sin(time * 2.6) * hover, 0);
    torso.current.rotation.set((now.lean ?? 0) + breath * 0.008, now.twist ?? 0, Math.sin(time * 0.75) * 0.008);
    torso.current.scale.y = 1 + breath * 0.008;
    head.current.position.y = neck - shoulders * 0.03 + breath * 0.004;
    head.current.rotation.set((now.headPitch ?? 0) + Math.sin(time * 1.3) * 0.012, (now.headYaw ?? 0) + Math.sin(time * 0.8 + 1) * 0.02,
      (now.headRoll ?? 0) + Math.sin(time * 1.05) * 0.012, "YXZ");
    legs.forEach((leg) => { if (leg.current) leg.current.scale.y = (hip - crouch) / hip; });
    root.current.updateWorldMatrix(true, true);
    holder.current.updateWorldMatrix(true, false);
    const toLocal = scratch.matrix.copy(holder.current.matrixWorld).invert().clone();

    arms.forEach((arm, index) => {
      const side = SIDES[index];
      const [shoulder, target, elbow, pole, facing, tip, along] = temp;
      shoulder.set(side * shoulderX, shoulderY - shoulders * 0.075, shoulders * 0.05).applyMatrix4(torso.current.matrixWorld).applyMatrix4(toLocal);
      facing.set(0, 0, 1).transformDirection(root.current.matrixWorld);
      target.set(side * restX, restY + breath * 0.006, 0.1 + shoulders * 0.05).applyMatrix4(torso.current.matrixWorld).applyMatrix4(toLocal);
      const wanted = index === 0 ? now.right : now.left, rest = (index === 0 ? now.rightRest : now.leftRest) ?? 0;
      if (wanted) target.lerp(tip.fromArray(wanted as number[]), 1 - rest);
      along.copy(target).sub(shoulder);
      const reach = Math.min(along.length(), upper + fore - 0.004);
      along.normalize(); target.copy(shoulder).addScaledVector(along, reach);
      const bend = Math.acos(THREE.MathUtils.clamp((upper ** 2 + reach ** 2 - fore ** 2) / (2 * upper * reach), -1, 1));
      pole.set(side * 0.55, -1, -0.35).transformDirection(root.current.matrixWorld);
      pole.addScaledVector(along, -pole.dot(along)).normalize();
      elbow.copy(shoulder).addScaledVector(along, Math.cos(bend) * upper).addScaledVector(pole, Math.sin(bend) * upper);
      orient(arm.upper.current, shoulder, elbow, facing);
      orient(arm.fore.current, elbow, target, facing);
      const aim = index === 0 ? now.aimRight : now.aimLeft;
      tip.copy(target);
      if (aim) tip.add(pole.fromArray(aim as number[]).normalize()); else tip.add(pole.copy(target).sub(elbow).normalize());
      orient(arm.hand.current, target, tip, facing);
      const point = (index === 0 ? now.pointRight : now.pointLeft) ?? 0;
      arm.finger.current.scale.y = 0.05 + point * 0.95;
      arm.finger.current.position.y = -0.07 - point * 0.07;
      arm.finger.current.visible = point > 0.02;
    });

    let openness = 1 - (now.squint ?? 0);
    for (const blink of BLINKS) if (time > blink && time < blink + BLINK_SECONDS) openness = 0.1;
    const gaze = (now.gaze ?? [0, 0]).map(Math.round), brow = Math.round(now.brow ?? 0), mouth = now.mouth ?? "neutral";
    const faceId = [brow, mouth, gaze, Math.round(openness * 4)].join();
    if (faceId !== faceKey.current) {
      faceKey.current = faceId; face.context.clearRect(0, 0, pixels[0], pixels[1]); draw(face.context, { brow, mouth, gaze, openness }); face.texture.needsUpdate = true;
    }
  });

  return <group ref={holder}>
    <group ref={root}>
      {Leg && legs.map((leg, index) => <group key={index} ref={leg}><Leg side={SIDES[index]} /></group>)}
      <group ref={torso}>
        <Torso />
        <group ref={head}><group position={[0, headMiddle, 0.02]}>
          <Head />
          <mesh position={position as [number, number, number]}><planeGeometry args={[size[0], size[1]]} />
            <meshStandardMaterial map={face.texture} transparent alphaTest={0.5} roughness={0.7}
              emissive={glow ? "#ffffff" : "#000000"} emissiveMap={glow ? face.texture : null} emissiveIntensity={glow ?? 0} /></mesh>
        </group></group>
      </group>
    </group>
    {arms.map((arm, index) => <group key={index}>
      <group ref={arm.upper}><UpperArm side={SIDES[index]} /></group>
      <group ref={arm.fore}><Forearm side={SIDES[index]} /></group>
      <group ref={arm.hand}><Hand side={SIDES[index]} finger={arm.finger} /></group>
    </group>)}
  </group>;
}
