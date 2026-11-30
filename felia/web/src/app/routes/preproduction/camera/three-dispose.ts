/**
 * Frees what a part of a Three.js scene holds in the graphics card: every geometry and material under it, each one
 * once (several meshes share a material). The renderers free their own (`camera-stage.ts`).
 */
import type { BufferGeometry, Material, Mesh, Object3D } from "three";

/**
 * Disposes every geometry and material under `root` (itself included) and takes its children out.
 *
 * @param root the part of the scene.
 */
export function disposeObjectTree(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  root.traverse((object) => {
    const { geometry, material } = object as Partial<Mesh>;
    if (geometry) geometries.add(geometry);
    for (const each of Array.isArray(material) ? material : material ? [material] : []) materials.add(each);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  root.clear();
}
