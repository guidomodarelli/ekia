/**
 * The studio at night that shows softly behind the 3D shots.
 * It is a separate, still scene: each shot says where in the room it happens (`View.place`) and its camera sees that part.
 * It is drawn with a wider lens than the action, so it is always blurrier than the character.
 */
import { useMemo } from "react";
import { createPortal } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boxGeometry, useDrawing } from "./pieces";

export const roomScene = new THREE.Scene();

/** Colors of the room. The amber is muted on purpose: the accent orange is kept for what is valuable. */
const ROOM = {
  air: "#0B0D0D", plaster: "#6A6459", shelf: "#5A3A26", shelfBack: "#2E2019", metal: "#2A2725", pot: "#3B3E3C", leaf: "#5A8468",
  chair: "#5A7472", chairLeg: "#3A271B", amber: "#D9A066", shade: "#B98550", frame: "#2B2320", slat: "#5E6460",
};
const BOOKS = ["#5B4A3C", "#3F5552", "#6B5A48", "#4A3A34", "#2F4648", "#7A6A56", "#554238", "#48504A"];
const BOXES = ["#7A6750", "#6A6256", "#4C5A57"];
const WALL_Z = -6, SIDE_X = 7.7;
const SHELF = { x: -2.35, width: 2.7, height: 4.4, depth: 0.5, rows: 6 };
const WINDOW = { x: 2.0, y: 2.75, width: 1.7, height: 2.5 };
const LAMP = { x: 7.05, z: -4.9, y: 3.05 };
const BEDSIDE = { x: 3.15, z: -5.55, top: 0.95 };
const PLANK_UNITS = 4;
const CHAIR_SCALE = 1.22;

/** Repeatable randomness: the room comes out the same in every frame and every render. */
function seededRandom(seed: number) {
  let state = seed;
  return () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
}

interface Part { size: readonly number[]; at: readonly number[]; color: string; turn?: readonly number[]; bevel?: number }
/** Joins many boxes into a single mesh with a color per vertex. */
function mergeParts(parts: Part[]) {
  return mergeGeometries(parts.map(({ size, at, color, turn = [0, 0, 0], bevel = 0.015 }) => {
    const piece = boxGeometry(size, bevel).clone(), tint = new THREE.Color(color);
    piece.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn[0], turn[1], turn[2])).setPosition(at[0], at[1], at[2]));
    const colors = new Float32Array(piece.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    piece.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return piece;
  }));
}

/** Wooden planks, shared by the floor of the room and the sharp floor under the character. */
export function usePlanks() {
  const { texture } = useDrawing(1024, 1024, (context) => {
    const random = seededRandom(11), planks = 10, size = 1024 / planks;
    for (let column = 0; column < planks; column++) {
      let top = -random() * 500;
      while (top < 1024) {
        const length = 420 + random() * 300, light = 17 + random() * 6;
        context.fillStyle = `hsl(${20 + random() * 6} 32% ${light}%)`; context.fillRect(column * size, top, size, length);
        for (let line = 0; line < 14; line++) {
          context.fillStyle = `hsl(20 35% ${light - 5 + random() * 8}% / .35)`;
          context.fillRect(column * size + random() * size, top, 1 + random() * 2, length);
        }
        context.fillStyle = "rgba(8,5,3,.75)"; context.fillRect(column * size, top, size, 3);
        top += length;
      }
      context.fillStyle = "rgba(8,5,3,.75)"; context.fillRect(column * size, 0, 3, 1024);
    }
  });
  return texture;
}
/** Aligns the planks with the room when the scene happens at `place`. */
export const alignPlanks = (texture: THREE.Texture, planeSize: number, place: readonly number[]) => {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(planeSize / PLANK_UNITS);
  texture.offset.set(place[0] / PLANK_UNITS, -place[1] / PLANK_UNITS);
};

function usePlaster() {
  const { texture } = useDrawing(1024, 1024, (context) => {
    const random = seededRandom(5);
    context.fillStyle = "#b4b4b4"; context.fillRect(0, 0, 1024, 1024);
    for (let stain = 0; stain < 900; stain++) {
      const x = random() * 1024, y = random() * 1024, radius = 20 + random() * 110, tone = random() > 0.5 ? 255 : 40;
      const patch = context.createRadialGradient(x, y, 0, x, y, radius);
      patch.addColorStop(0, `rgba(${tone},${tone},${tone},.07)`); patch.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
      context.fillStyle = patch; context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  });
  return texture;
}

/** City at night: petrol volumes and distant windows, without signs. */
function useCity() {
  const { texture } = useDrawing(512, 768, (context) => {
    const random = seededRandom(23), sky = context.createLinearGradient(0, 0, 0, 768);
    sky.addColorStop(0, "#0A2024"); sky.addColorStop(1, "#1F5458");
    context.fillStyle = sky; context.fillRect(0, 0, 512, 768);
    for (let layer = 0; layer < 3; layer++) for (let x = -20; x < 512; x += 46 + random() * 40) {
      const width = 50 + random() * 50, top = 230 + layer * 110 + random() * 200;
      context.fillStyle = ["#17444A", "#103339", "#0A2328"][layer]; context.fillRect(x, top, width, 768);
      for (let y = top + 16; y < 760; y += 24) for (let column = x + 8; column < x + width - 10; column += 16) if (random() > 0.8) {
        context.fillStyle = random() > 0.45 ? "#7FB4AE" : "#B99A6C"; context.fillRect(column, y, 7, 10);
      }
    }
  });
  return texture;
}

function shelfParts() {
  const random = seededRandom(42), parts: Part[] = [], { x, width, height, depth, rows } = SHELF, front = WALL_Z + depth / 2 + 0.02;
  parts.push({ size: [width, height, 0.05], at: [x, height / 2, WALL_Z + 0.05], color: ROOM.shelfBack });
  for (let side = 0; side < 3; side++) parts.push({ size: [0.08, height, depth], at: [x + (side - 1) * width / 2, height / 2, front], color: ROOM.shelf });
  for (let row = 0; row <= rows; row++) parts.push({ size: [width, 0.07, depth], at: [x, 0.08 + row * (height - 0.12) / rows, front], color: ROOM.shelf });
  for (let row = 0; row < rows; row++) for (let half = 0; half < 2; half++) {
    const base = 0.115 + row * (height - 0.12) / rows, end = x + half * width / 2 - 0.08;
    let cursor = x + (half - 1) * width / 2 + 0.09;
    while (cursor < end - 0.1) {
      const pick = random();
      if (pick > 0.9 && cursor < end - 0.5) {
        const boxHeight = 0.36 + random() * 0.08;
        parts.push({ size: [0.44, boxHeight, 0.36], at: [cursor + 0.23, base + boxHeight / 2, front + 0.02], color: BOXES[Math.floor(random() * BOXES.length)] });
        cursor += 0.5;
      } else if (pick < 0.07) cursor += 0.12 + random() * 0.16;
      else {
        const thick = 0.05 + random() * 0.065, tall = 0.36 + random() * 0.2, lean = random() > 0.93 ? 0.14 : 0;
        parts.push({ size: [thick, tall, 0.3], at: [cursor + thick / 2 + lean * 0.2, base + tall / 2, front - 0.02 + random() * 0.05], turn: [0, 0, -lean], color: BOOKS[Math.floor(random() * BOOKS.length)], bevel: 0.006 });
        cursor += thick + 0.006 + lean * 0.4;
      }
    }
  }
  return parts;
}

function chairParts(x: number, z: number, yaw: number) {
  const frame = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z), point = new THREE.Vector3();
  const place = (size: number[], at: number[], color: string, tilt = 0, bevel = 0.07): Part =>
    ({ size: size.map((side) => side * CHAIR_SCALE), at: point.fromArray(at).multiplyScalar(CHAIR_SCALE).applyMatrix4(frame).toArray(), turn: [tilt, yaw, 0], color, bevel });
  return [place([0.95, 0.2, 0.9], [0, 0.62, 0], ROOM.chair), place([0.95, 0.95, 0.18], [0, 1.14, -0.42], ROOM.chair, -0.12),
    ...[-1, 1].flatMap((side) => [place([0.1, 0.08, 0.8], [side * 0.53, 0.95, 0], ROOM.chairLeg, 0, 0.02),
      ...[-1, 1].map((end) => place([0.08, end > 0 ? 0.92 : 0.6, 0.08], [side * 0.5, end > 0 ? 0.46 : 0.3, end * 0.38], ROOM.chairLeg, 0, 0.015))])];
}

function windowParts() {
  const { x, y, width, height } = WINDOW, parts: Part[] = [];
  for (const side of [-1, 1]) {
    parts.push({ size: [0.12, height + 0.24, 0.16], at: [x + side * (width / 2 + 0.05), y, WALL_Z + 0.08], color: ROOM.frame });
    parts.push({ size: [width + 0.24, 0.12, 0.2], at: [x, y + side * (height / 2 + 0.05), WALL_Z + 0.1], color: ROOM.frame });
  }
  for (let slat = 0; slat < 24; slat++) parts.push({ size: [width - 0.02, 0.012, 0.085], at: [x, y + height / 2 - 0.06 - slat * 0.104, WALL_Z + 0.13], turn: [0.5, 0, 0], color: ROOM.slat, bevel: 0.004 });
  return parts;
}

function plantParts(x: number, z: number) {
  const random = seededRandom(77), parts: Part[] = [];
  parts.push({ size: [0.62, 0.66, 0.62], at: [x, 0.33, z], color: ROOM.pot, bevel: 0.08 });
  for (let stem = 0; stem < 5; stem++) {
    const angle = stem * 1.257 + random(), lean = 0.12 + random() * 0.2, length = 2.2 + random() * 1.2;
    for (let leaf = 0; leaf < 9; leaf++) {
      const along = 0.35 + (leaf / 9) * 0.65, turn = angle + leaf * 2.4;
      const base = [x + Math.cos(angle) * lean * along * length, 0.6 + along * length, z + Math.sin(angle) * lean * along * length];
      parts.push({ size: [0.5, 0.012, 0.17], at: [base[0] + Math.cos(turn) * 0.24, base[1], base[2] + Math.sin(turn) * 0.24], turn: [0.3, -turn, 0.35 - random() * 0.9], color: ROOM.leaf, bevel: 0.005 });
    }
    parts.push({ size: [0.03, length, 0.03], at: [x + Math.cos(angle) * lean * length * 0.5, 0.6 + length / 2, z + Math.sin(angle) * lean * length * 0.5], turn: [Math.sin(angle) * lean, 0, -Math.cos(angle) * lean], color: ROOM.leaf });
  }
  return parts;
}

function ContactShadow({ at, size, texture, power = 0.8 }: { at: number[]; size: number[]; texture: THREE.Texture; power?: number }) {
  return <mesh position={[at[0], 0.022, at[1]]} rotation-x={-Math.PI / 2}><planeGeometry args={[size[0], size[1]]} />
    <meshBasicMaterial map={texture} transparent opacity={power} depthWrite={false} /></mesh>;
}

/** Lit fabric shade: it glows a little and never reaches the accent orange. */
function LampShade({ at, radius, height, power }: { at: [number, number, number]; radius: number; height: number; power: number }) {
  return <mesh position={at}><cylinderGeometry args={[radius * 0.72, radius, height, 40, 1, true]} />
    <meshBasicMaterial color={new THREE.Color(ROOM.shade).multiplyScalar(power)} side={THREE.DoubleSide} /></mesh>;
}

export function Room() {
  const planks = usePlanks(), plaster = usePlaster(), city = useCity();
  const furniture = useMemo(() => mergeParts([
    ...shelfParts(), ...windowParts(), ...chairParts(1.8, -4.5, -0.3), ...chairParts(6.4, -4.4, -0.35), ...plantParts(4.2, -5.35),
    { size: [0.05, LAMP.y, 0.05], at: [LAMP.x, LAMP.y / 2, LAMP.z], color: ROOM.metal }, { size: [0.5, 0.05, 0.5], at: [LAMP.x, 0.03, LAMP.z], color: ROOM.metal, bevel: 0.02 },
    { size: [1.5, 0.08, 0.5], at: [BEDSIDE.x - 0.4, BEDSIDE.top - 0.04, BEDSIDE.z], color: ROOM.shelf }, { size: [1.42, 0.8, 0.44], at: [BEDSIDE.x - 0.4, 0.48, BEDSIDE.z], color: ROOM.shelfBack },
    { size: [0.16, 0.22, 0.16], at: [BEDSIDE.x, BEDSIDE.top + 0.11, BEDSIDE.z], color: ROOM.pot, bevel: 0.05 },
    { size: [SIDE_X * 2, 0.2, 0.05], at: [1, 0.1, WALL_Z + 0.03], color: ROOM.shelfBack }, { size: [0.05, 0.2, 14], at: [SIDE_X - 0.03, 0.1, 1], color: ROOM.shelfBack },
  ]), []);
  const { texture: shadow } = useDrawing(128, 128, (context) => {
    const fade = context.createRadialGradient(64, 64, 8, 64, 64, 64);
    fade.addColorStop(0, "rgba(0,0,0,1)"); fade.addColorStop(0.55, "rgba(0,0,0,.6)"); fade.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = fade; context.fillRect(0, 0, 128, 128);
  });
  const { texture: rug } = useDrawing(512, 512, (context) => {
    const random = seededRandom(9);
    context.fillStyle = "#24403F"; context.fillRect(0, 0, 512, 512);
    context.strokeStyle = "#304B48"; context.lineWidth = 9; context.strokeRect(34, 34, 444, 444); context.lineWidth = 3; context.strokeRect(56, 56, 400, 400);
    for (let thread = 0; thread < 5000; thread++) { context.fillStyle = random() > 0.5 ? "rgba(255,240,220,.05)" : "rgba(0,0,0,.1)"; context.fillRect(random() * 512, random() * 512, 7, 2); }
  });
  useMemo(() => { alignPlanks(planks, 40, [0, 0]); plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping; plaster.repeat.set(7, 2.4); }, []);
  const plasterProps = { map: plaster, bumpMap: plaster, bumpScale: 1.6, color: ROOM.plaster, roughness: 0.96 };
  return createPortal(<>
    <color attach="background" args={[ROOM.air]} />
    <hemisphereLight args={["#3C6A6E", "#3A2618", 1.25]} />
    <pointLight position={[LAMP.x, LAMP.y - 0.05, LAMP.z]} color={ROOM.amber} intensity={9} decay={1.6} castShadow
      shadow-mapSize={[1024, 1024]} shadow-bias={-0.002} shadow-normalBias={0.03} shadow-radius={6} />
    <pointLight position={[BEDSIDE.x, BEDSIDE.top + 0.5, BEDSIDE.z + 0.15]} color={ROOM.amber} intensity={1.1} decay={2} />
    {[-0.75, 0.55].flatMap((side) => [2.8, 1.4].map((height) => <pointLight key={`${side}${height}`} position={[SHELF.x + side, height, WALL_Z + 1.0]} color={ROOM.amber} intensity={0.75} decay={1.8} />))}
    <pointLight position={[-1.25, 0.9, -2.0]} color={ROOM.amber} intensity={2.6} decay={2} />
    <pointLight position={[WINDOW.x, WINDOW.y, WALL_Z + 0.9]} color="#4F9497" intensity={1.2} decay={2} />
    <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[40, 40]} /><meshStandardMaterial map={planks} roughness={0.7} /></mesh>
    {[[0, 0.1, 5.6, 4.6], [6.0, -4.1, 3.0, 2.5]].map(([x, z, width, depth]) => <mesh key={x} position={[x, 0.012, z]} rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[width, depth]} /><meshStandardMaterial map={rug} roughness={1} /></mesh>)}
    <mesh position={[0, 4, WALL_Z]} receiveShadow><planeGeometry args={[40, 8]} /><meshStandardMaterial {...plasterProps} /></mesh>
    <mesh position={[SIDE_X, 4, 0]} rotation-y={-Math.PI / 2} receiveShadow><planeGeometry args={[40, 8]} /><meshStandardMaterial {...plasterProps} /></mesh>
    <mesh position={[WINDOW.x, WINDOW.y, WALL_Z + 0.02]}><planeGeometry args={[WINDOW.width, WINDOW.height]} /><meshBasicMaterial map={city} color="#8A8A8A" /></mesh>
    <mesh geometry={furniture} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={0.75} side={THREE.DoubleSide} /></mesh>
    <mesh position={[SHELF.x, 2.82, WALL_Z + 0.5]}><boxGeometry args={[SHELF.width - 0.2, 0.02, 0.03]} /><meshBasicMaterial color="#8A6238" /></mesh>
    <LampShade at={[LAMP.x, LAMP.y, LAMP.z]} radius={0.42} height={0.5} power={0.62} />
    <LampShade at={[BEDSIDE.x, BEDSIDE.top + 0.4, BEDSIDE.z]} radius={0.2} height={0.26} power={0.6} />
    <ContactShadow at={[SHELF.x, WALL_Z + 0.5]} size={[3.6, 1.5]} texture={shadow} />
    <ContactShadow at={[1.8, -4.45]} size={[2.0, 1.9]} texture={shadow} /><ContactShadow at={[6.4, -4.35]} size={[2.0, 1.9]} texture={shadow} />
    <ContactShadow at={[4.2, -5.35]} size={[1.3, 1.2]} texture={shadow} /><ContactShadow at={[LAMP.x, LAMP.z]} size={[0.9, 0.9]} texture={shadow} />
    <ContactShadow at={[BEDSIDE.x - 0.4, BEDSIDE.z + 0.1]} size={[2.1, 1.1]} texture={shadow} />
  </>, roomScene);
}
