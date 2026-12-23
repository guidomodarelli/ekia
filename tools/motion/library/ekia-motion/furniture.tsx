/** Furniture that any shot can use. */
import { useMemo } from "react";
import * as THREE from "three";
import { PALETTE } from "./palette";
import { Box, useDrawing } from "./pieces";

/** Height of the table: what rests on it goes at this `y`. */
export const DESK_TOP = 0.86;
const TEXTURE_SIZE = 1024, GRAIN_LINES = 260;

/** Soft grain along the table, around a single wood color. */
function useDeskWood() {
  const { texture } = useDrawing(TEXTURE_SIZE, TEXTURE_SIZE, (context) => {
    context.fillStyle = PALETTE.desk; context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    for (let line = 0; line < GRAIN_LINES; line++) {
      const y = (line * 377.7) % TEXTURE_SIZE, wave = 4 + (line % 7) * 2, dark = line % 3 > 0;
      context.strokeStyle = dark ? `rgba(38,18,8,${0.08 + (line % 5) * 0.03})` : "rgba(190,130,90,.09)";
      context.lineWidth = 1 + (line % 4);
      context.beginPath(); context.moveTo(0, y);
      for (let x = 0; x <= TEXTURE_SIZE; x += 32) context.lineTo(x, y + Math.sin(x * 0.006 + line) * wave + Math.sin(x * 0.017 + line * 2.3) * 2);
      context.stroke();
    }
  });
  return useMemo(() => new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5 }), []);
}

export function Desk({ width = 3.4, depth = 2.4, z = 0.78 }) {
  return <group position={[0, 0, z]}>
    <Box size={[width, 0.12, depth]} material={useDeskWood()} position={[0, DESK_TOP - 0.06, 0]} />
    <Box size={[width - 0.2, DESK_TOP - 0.12, depth - 0.2]} color={PALETTE.deskSide} roughness={0.9} position={[0, (DESK_TOP - 0.12) / 2, 0]} />
  </group>;
}
