/** Película de ejemplo: cambiá los planos, los textos y los tiempos por los de tu pieza. */
import { useRef } from "react";
import type { Group } from "three";
import {
  Box, Character, DESK_TOP, Desk, PALETTE, Shot, Word, easeOut, keyed, letteringView, mix, ramp, useMovie,
  type Movie, type Pose, type Span, type View,
} from "ekia-motion";

const HOOK: Span = [0, 2.4], DESK: Span = [2.4, 6];
/** El instante en que el bloque toca la mesa: el mismo que lleva el sonido en movie.json. */
const LANDING = 3.6;

function Hook() {
  return <Shot span={HOOK} camera={(time) => letteringView(time)}>
    <Word text="Tu idea" x={132} y={640} size={210} at={0.1} />
    <Word text="en 3D" x={132} y={860} size={250} at={0.7} color={PALETTE.accent} />
  </Shot>;
}

function Block() {
  const block = useRef<Group>(null!);
  useMovie((time) => {
    const fall = ramp(time, LANDING - 0.45, LANDING, (progress) => progress ** 2);
    block.current.position.y = mix(DESK_TOP + 2.2, DESK_TOP + 0.16, fall);
  });
  return <group ref={block} position={[0.55, 0, 0.7]}><Box size={[0.6, 0.32, 0.4]} color={PALETTE.accent} /></group>;
}

function DeskShot() {
  const pose = (time: number): Pose => ({
    position: [-0.25, 0, -0.45],
    right: [-0.75, DESK_TOP + 0.07, 0.05], left: [0.2, DESK_TOP + 0.07, 0.05],
    headPitch: keyed(time, [[LANDING - 0.4, 0], [LANDING, 0.22, easeOut], [LANDING + 1, 0.05]]),
    gaze: [time > LANDING - 0.4 && time < LANDING + 0.8 ? 1 : 0, 0],
    brow: time > LANDING ? 1 : 0, mouth: time > LANDING + 0.2 ? "grin" : "smile",
  });
  const camera = (time: number): View => ({
    position: [0.1, 2.4, 9.4 - (time - DESK[0]) * 0.1], look: [0, 1.3, 0], focus: [0, 1.35, 0], aperture: 0.06, fog: [11, 18],
  });
  return <Shot span={DESK} camera={camera}><Desk /><Block /><Character pose={pose} /></Shot>;
}

const movie: Movie = {
  scenes: <><Hook /><DeskShot /></>,
  subtitles: [[2.6, 5.8, "Cada objeto llega\ncuando *la voz* lo dice."]],
  bareSpans: [HOOK],
};
export default movie;
