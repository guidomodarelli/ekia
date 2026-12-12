/**
 * Provides common finishes, bevels and lighting responses for the insert library.
 * @module shapes
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const materials = new Map();

/**
 * Shares equivalent finishes across the document meshes.
 * @param {number} color - sRGB color in hex notation.
 * @param {number} [metal] - Metallic fraction.
 * @param {number} [roughness] - Surface roughness.
 * @returns {THREE.MeshStandardMaterial} Shaded material.
 */
export function paint(color, metal = 0, roughness = 0.48) {
  const key = [color, metal, roughness].join("/");
  if (!materials.has(key))
    materials.set(
      key,
      new THREE.MeshStandardMaterial({ color, metalness: metal, roughness }),
    );
  return materials.get(key);
}

/**
 * Adds a solid object affected by both ambient lighting and directional shadows.
 * @param {THREE.Object3D} parent - Local coordinate system.
 * @param {THREE.BufferGeometry} geometry - Solid shape.
 * @param {THREE.Material} material - Surface finish.
 * @param {number} x - Horizontal coordinate.
 * @param {number} y - Height above the local origin.
 * @param {number} z - Depth toward the viewer.
 * @returns {THREE.Mesh} Attached mesh, ready for local rotation.
 */
export function piece(parent, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Rounds the edges without allowing the bevels of thin parts to overlap.
 * @param {THREE.Object3D} parent - Local coordinate system.
 * @param {THREE.Material} material - Surface finish.
 * @param {number} x - Center along the horizontal axis.
 * @param {number} y - Center along the vertical axis.
 * @param {number} z - Center along the depth axis.
 * @param {number} width - Width in scene units.
 * @param {number} height - Height in scene units.
 * @param {number} depth - Depth in scene units.
 * @param {number} [radius] - Requested bevel radius.
 * @returns {THREE.Mesh} Attached rounded box.
 */
export function block(
  parent,
  material,
  x,
  y,
  z,
  width,
  height,
  depth,
  radius = 0.05,
) {
  return piece(
    parent,
    new RoundedBoxGeometry(
      width,
      height,
      depth,
      2,
      Math.min(width / 2, height / 2, depth / 2, radius),
    ),
    material,
    x,
    y,
    z,
  );
}

export const blue = paint(0x1646c2, 0.1, 0.32),
  cyan = paint(0x4585ff, 0.08, 0.3),
  navy = paint(0x122a60),
  silver = paint(0xe2e9ff, 0.76, 0.2),
  lining = paint(0x28467e),
  white = paint(0xfffbed),
  ink = paint(0x203358),
  gold = paint(0xff9305, 0.08, 0.45),
  red = paint(0xe93220),
  green = paint(0x007318),
  amber = paint(0xfc7104);
