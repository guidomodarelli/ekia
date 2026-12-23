/** Shared pieces: beveled boxes and text as a texture. */
import { useMemo, type Ref } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const FONT = "Bricolage";
const geometries = new Map<string, THREE.BufferGeometry>();
export function boxGeometry(size: readonly number[], bevel = 0.018) {
  const id = [...size, bevel].join();
  if (!geometries.has(id)) geometries.set(id, new RoundedBoxGeometry(size[0], size[1], size[2], 3, Math.min(bevel, Math.min(...size) * 0.45)));
  return geometries.get(id)!;
}

interface BoxProps { size: readonly number[]; color?: string; roughness?: number; emissive?: number; bevel?: number;
  meshRef?: Ref<THREE.Mesh>; material?: THREE.Material; [prop: string]: unknown }
export function Box({ size, color, roughness = 0.62, emissive = 0, bevel, meshRef, material, ...rest }: BoxProps) {
  return <mesh ref={meshRef} geometry={boxGeometry(size, bevel)} material={material} castShadow receiveShadow {...rest}>
    {!material && <meshStandardMaterial color={color} roughness={roughness} emissive={color} emissiveIntensity={emissive} />}
  </mesh>;
}

/** Texture drawn on a canvas. `draw` can be called again to animate it. */
export function useDrawing(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void, nearest = false) {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d")!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    if (nearest) { texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.generateMipmaps = false; }
    draw(context);
    return { texture, context };
  }, []);
}

/** Scale between pixels of the reel and the world, for a plane at a given distance. */
export const worldPerPixel = (distance: number, fov = 30) => (2 * distance * Math.tan((fov * Math.PI) / 360)) / 1920;

/** Flat single-line text. Its origin is on the left, on the middle line of the capitals. */
export function useText(text: string, pixels: number, color: string, unit: number) {
  return useMemo(() => {
    const scale = 1.5, font = `800 ${pixels * scale}px ${FONT}`;
    const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!;
    context.font = font; context.letterSpacing = `${-0.025 * pixels * scale}px`;
    const measured = context.measureText(text).width, pad = pixels * scale * 0.12;
    canvas.width = Math.ceil(measured + pad * 2); canvas.height = Math.ceil(pixels * scale * 1.5);
    context.font = font; context.letterSpacing = `${-0.025 * pixels * scale}px`;
    context.fillStyle = color; context.textBaseline = "alphabetic";
    context.fillText(text, pad, canvas.height * 0.5 + pixels * scale * 0.35);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; texture.premultiplyAlpha = true;
    const width = (canvas.width / scale) * unit, height = (canvas.height / scale) * unit;
    const geometry = new THREE.PlaneGeometry(width, height);
    geometry.translate(width / 2 - (pad / scale) * unit, 0, 0);
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, premultipliedAlpha: true, depthWrite: false, fog: false });
    return { geometry, material, width: (measured / scale) * unit };
  }, []);
}
