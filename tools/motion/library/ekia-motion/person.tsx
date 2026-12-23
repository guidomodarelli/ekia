/** The voxel person: a body of boxes with a shirt, glasses, a watch and a pixel face. */
import { useMemo, type Ref } from "react";
import type * as THREE from "three";
import type { Expression, Look, Mouth, SideProps } from "./character";
import { PALETTE } from "./palette";
import { Box } from "./pieces";

const HEAD = 0.84, PIXELS = 24, PIXEL = HEAD / PIXELS, FRONT = HEAD / 2;
const UPPER = 0.36, FORE = 0.42;

const MOUTHS: Record<Mouth, [number, number, number, string][]> = {
  neutral: [[9, 18, 6, "ink"]],
  small: [[10, 18, 4, "ink"]],
  smile: [[8, 17, 1, "ink"], [9, 18, 6, "ink"], [15, 17, 1, "ink"]],
  grin: [[7, 16, 10, "ink"], [8, 17, 8, "bone"], [8, 18, 8, "ink"], [9, 19, 6, "ink"]],
  sad: [[9, 17, 6, "ink"], [8, 18, 1, "ink"], [15, 18, 1, "ink"]],
  effort: [[8, 16, 8, "ink"], [8, 17, 8, "bone"], [8, 18, 8, "ink"]],
};

function drawFace(context: CanvasRenderingContext2D, { brow, mouth, gaze, openness }: Expression) {
  const dot = (x: number, y: number, width: number, height: number, color: string) => {
    context.fillStyle = color; context.fillRect(x, y, width, height);
  };
  const eyeRows = Math.max(1, Math.round(4 * openness));
  for (const x of [6, 15]) {
    dot(x + gaze[0], 13 + gaze[1] - Math.ceil(eyeRows / 2), 3, eyeRows, PALETTE.ink);
    if (eyeRows >= 3) dot(x + gaze[0], 13 + gaze[1] - Math.ceil(eyeRows / 2), 1, 1, PALETTE.bone);
  }
  // brow > 0: raised eyebrows; brow < 0: the inner end goes up (worry); -2: frown of effort.
  const lift = brow > 0 ? -Math.round(brow) : 0, inner = brow === -2 ? 1 : brow < 0 ? -1 : 0;
  dot(5, 6 + lift, 3, 1, PALETTE.hair); dot(8, 6 + lift + inner, 2, 1, PALETTE.hair);
  dot(16, 6 + lift, 3, 1, PALETTE.hair); dot(14, 6 + lift + inner, 2, 1, PALETTE.hair);
  for (const [x, y, width, color] of MOUTHS[mouth]) dot(x, y, width, 1, color === "ink" ? PALETTE.ink : PALETTE.bone);
}

/** Hair cubes: top, back of the head and a fringe combed to the side. */
function hairCells() {
  const cells: [number, number, number, number][] = [], step = HEAD / 7;
  for (let column = 0; column < 8; column++) for (let row = 0; row < 8; row++) {
    const x = (column - 3.5) * step, z = (row - 3.5) * step;
    const wave = Math.sin(column * 1.9 + row * 1.1) * 0.02 + (column < 5 ? 0.03 : 0);
    cells.push([x, HEAD / 2 + 0.035 + wave, z, step]);
    const edge = column === 0 || column === 7;
    if (row === 0) for (let level = 1; level <= 5; level++) cells.push([x, HEAD / 2 - level * step + 0.04, z, step]);
    else if (edge && row < 5) for (let level = 1; level <= (row < 3 ? 4 : 2); level++) cells.push([x, HEAD / 2 - level * step + 0.04, z, step]);
    if (row === 7 && column < 6) cells.push([x, HEAD / 2 - step * (column < 3 ? 0.75 : 0.4) + 0.03, z + 0.01, step]);
  }
  return cells;
}

function Head() {
  const hair = useMemo(hairCells, []), eye = (column: number) => (column - PIXELS / 2) * PIXEL;
  return <>
    <Box size={[HEAD, HEAD, HEAD]} color={PALETTE.skin} bevel={0.03} />
    <Box size={[0.09, 0.09, 0.07]} color={PALETTE.skinShade} position={[0, -0.09, FRONT + 0.03]} />
    {[-1, 1].map((side) => <Box key={side} size={[0.07, 0.17, 0.15]} color={PALETTE.skinShade} position={[side * (FRONT + 0.03), -0.04, 0.0]} />)}
    {hair.map(([x, y, z, step], index) => <Box key={index} size={[step, step, step]} color={PALETTE.hair} roughness={0.85} position={[x, y, z]} />)}
    {[7.5, 16.5].map((column) => <group key={column} position={[eye(column), eye(12) - 0.02, FRONT + 0.055]}>
      <Box size={[0.28, 0.032, 0.035]} color={PALETTE.frame} roughness={0.3} position={[0, 0.125, 0]} />
      <Box size={[0.28, 0.026, 0.035]} color={PALETTE.frame} roughness={0.3} position={[0, -0.125, 0]} />
      <Box size={[0.026, 0.25, 0.035]} color={PALETTE.frame} roughness={0.3} position={[-0.128, 0, 0]} />
      <Box size={[0.026, 0.25, 0.035]} color={PALETTE.frame} roughness={0.3} position={[0.128, 0, 0]} />
    </group>)}
    <Box size={[0.07, 0.03, 0.035]} color={PALETTE.frame} position={[0, 0.04, FRONT + 0.055]} />
    {[-1, 1].map((side) => <Box key={side} size={[0.03, 0.035, 0.42]} color={PALETTE.frame} position={[side * (FRONT + 0.012), 0.04, FRONT - 0.15]} />)}
  </>;
}

function Torso() {
  return <>
    <Box size={[0.7, 0.62, 0.4]} color={PALETTE.shirt} position={[0, 0.31, 0]} roughness={0.8} />
    <Box size={[0.72, 0.07, 0.42]} color={PALETTE.shoe} position={[0, 0.02, 0]} />
    <Box size={[0.05, 0.5, 0.02]} color={PALETTE.cuff} position={[0, 0.32, 0.2]} />
    {[0.16, 0.29, 0.42].map((y) => <Box key={y} size={[0.022, 0.022, 0.02]} color={PALETTE.trousers} position={[0, y, 0.213]} />)}
    <Box size={[0.17, 0.15, 0.02]} color={PALETTE.cuff} position={[0.19, 0.38, 0.2]} />
    <Box size={[0.17, 0.07, 0.08]} color={PALETTE.cuff} position={[-0.11, 0.6, 0.18]} rotation-z={-0.35} />
    <Box size={[0.17, 0.07, 0.08]} color={PALETTE.cuff} position={[0.11, 0.6, 0.18]} rotation-z={0.35} />
  </>;
}

const Leg = ({ side }: SideProps) => <group position={[side * 0.18, 0, 0]}>
  <Box size={[0.28, 0.56, 0.3]} color={PALETTE.trousers} position={[0, 0.36, 0]} />
  <Box size={[0.3, 0.12, 0.42]} color={PALETTE.shoe} position={[0, 0.06, 0.06]} />
</group>;

const UpperArm = () => <Box size={[0.21, UPPER + 0.12, 0.23]} color={PALETTE.shirt} roughness={0.8} position={[0, -UPPER / 2, 0]} />;

const Forearm = ({ side }: SideProps) => <>
  <Box size={[0.235, 0.12, 0.25]} color={PALETTE.cuff} roughness={0.8} position={[0, -0.03, 0]} />
  <Box size={[0.145, FORE - 0.04, 0.145]} color={PALETTE.skin} position={[0, -0.19, 0]} />
  {side === 1 && <>
    <Box size={[0.165, 0.065, 0.165]} color={PALETTE.accent} emissive={0.55} position={[0, -0.265, 0]} />
    <Box size={[0.1, 0.1, 0.04]} color={PALETTE.accent} emissive={0.85} position={[0, -0.265, 0.09]} />
    <Box size={[0.066, 0.066, 0.012]} color={PALETTE.frame} position={[0, -0.265, 0.113]} />
  </>}
</>;

function Hand({ side, finger }: SideProps & { finger: Ref<THREE.Mesh> }) {
  return <>
    <Box size={[0.17, 0.17, 0.11]} color={PALETTE.skin} />
    <Box size={[0.055, 0.1, 0.075]} color={PALETTE.skinShade} position={[-side * 0.105, 0.0, 0.03]} />
    <Box meshRef={finger} size={[0.06, 0.16, 0.06]} color={PALETTE.skin} position={[-side * 0.04, -0.13, 0]} />
  </>;
}

export const person: Look = {
  Head, Torso, Leg, UpperArm, Forearm, Hand,
  face: { pixels: [PIXELS, PIXELS], size: [HEAD, HEAD], position: [0, 0, FRONT + 0.004], draw: drawFace },
};
