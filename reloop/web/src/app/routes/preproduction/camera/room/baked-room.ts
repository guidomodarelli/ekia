/**
 * A place of the camera viewer, ready to draw, and what the room's pieces share. A place (`place-<lugar>.glb`,
 * `reloop/blender/diorama.py`) is one mesh with all its light baked into one texture, so it is drawn unlit
 * (`MeshBasicMaterial`): no lights, no shadows to compute, one draw call. What lives is done on the GPU or with a
 * handful of points, on the stage's clock:
 *
 * - the plant's leaves sway (the model marks how much in the red of its `motion` colors; the vertex shader moves them);
 * - the screens flicker a little (the green of `motion`);
 * - dust floats in the window's light and the lamp's glow breathes (the model's `anchor-*` nodes say where).
 *
 * With reduced motion the clock stays at 0: everything still.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Group,
  MeshBasicMaterial,
  NormalBlending,
  Points,
  RGBAFormat,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Material,
  type Mesh,
  type Object3D,
  type Texture,
} from "three";

/** The dust, the lamp's glow and the steam: how many, how big and their color. */
export const ROOM_LIFE = {
  dust: { count: 140, spread: [1.6, 1.1, 1.2], size: 9, color: 0xfff4dc },
  steam: { count: 26, size: 14, color: 0xffffff },
  glow: { size: 1.1, color: 0xffc27a, opacity: 0.42 },
} as const;
/** Where the window's light goes (traveling), the same as `diorama.py`'s sun. */
const SUN_TRAVEL = new Vector3(-1, -0.5, 0.42).normalize();
const REGENERATE = "regeneralo con reloop/blender/diorama.py";

/** The stage's clock, as the shaders read it. */
export interface RoomClock {
  value: number;
}

/** A place ready to draw. */
export interface BakedRoom {
  root: Object3D;
  /** Its life at this instant of the stage's clock. */
  animate(seconds: number): void;
  dispose(): void;
}

/**
 * The baked material, unlit, with the leaves' sway and the screens' flicker added to Three.js' own shader (the
 * mesh's `motion` attribute, the model's colors, says where).
 *
 * @param original the model's material (its baked texture).
 * @param clock the stage's clock.
 * @returns the material.
 */
export function bakedMaterial(original: Material & { map?: Texture | null }, clock: RoomClock): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ map: original.map ?? null, side: original.side, name: "baked" });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 motion;\nuniform float uTime;\nvarying float vFlicker;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed += motion.r * vec3(
          0.035 * sin(uTime * 1.3 + position.y * 2.0 + position.x),
          0.006 * sin(uTime * 1.7 + position.x * 3.0),
          0.025 * sin(uTime * 1.05 + position.z * 2.5 + 1.7));
        vFlicker = motion.g;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vFlicker;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float flicker = 0.035 * sin(uTime * 2.1) + 0.03 * step(0.82, fract(sin(floor(uTime * 9.0) * 12.9898) * 43758.5));
        diffuseColor.rgb *= 1.0 + vFlicker * flicker;`,
      );
  };
  return material;
}

/**
 * Gives every mesh under `root` the baked material and its geometry a `motion` attribute (from the model's colors, on
 * a copy: the template stays), so the scene owns what it draws.
 *
 * @param root a copy of a place or of the furniture.
 * @param clock the stage's clock.
 * @param what the model's name, for the error.
 * @returns what was made (to dispose).
 * @throws when there is no mesh (an old or broken GLB).
 */
export function bake(root: Object3D, clock: RoomClock, what: string): { dispose(): void }[] {
  const made: { dispose(): void }[] = [];
  const materials = new Map<Material, MeshBasicMaterial>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone();
    const marks = geometry.getAttribute("color");
    if (marks) {
      geometry.setAttribute("motion", marks);
      geometry.deleteAttribute("color");
    } else
      geometry.setAttribute(
        "motion",
        new BufferAttribute(new Float32Array(geometry.getAttribute("position").count * 4), 4),
      );
    mesh.geometry = geometry;
    const original = mesh.material as Material;
    if (!materials.has(original)) materials.set(original, bakedMaterial(original, clock));
    mesh.material = materials.get(original)!;
    made.push(geometry);
  });
  if (!made.length) throw new Error(`baked-room:bake ${what} no tiene malla horneada: ${REGENERATE}`);
  return [...made, ...materials.values()];
}

/**
 * A soft round spot (the glow, the shadows under the furniture and the person), as data: no 2D canvas needed.
 *
 * @param color its color.
 * @param edge how far from the center (0..1) it is still solid.
 * @returns the texture.
 */
export function softSpot(color: number, edge = 0.45): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const { r, g, b } = new Color(color);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const reach = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const alpha =
        reach >= 1 ? 0 : reach <= edge ? 1 - (0.65 * reach) / edge : 0.35 * (1 - (reach - edge) / (1 - edge));
      const offset = (y * size + x) * 4;
      data[offset] = Math.round(r * 255);
      data[offset + 1] = Math.round(g * 255);
      data[offset + 2] = Math.round(b * 255);
      data[offset + 3] = Math.round(Math.max(0, alpha) * 255);
    }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Points that drift on the GPU: around `center` within `spread`, or (with `rise`) rising and fading like steam.
 *
 * @returns the points (their geometry and material to dispose).
 */
export function floatingPoints(options: {
  count: number;
  center: Vector3;
  spread: readonly [number, number, number];
  color: number;
  size: number;
  rise: boolean;
  clock: RoomClock;
}): Points<BufferGeometry, ShaderMaterial> {
  const seeds = new Float32Array(options.count * 3);
  for (let index = 0; index < options.count; index++) {
    // a fixed spread (a low-discrepancy sequence): the same dust every time
    seeds[index * 3] = (index * 0.618034) % 1;
    seeds[index * 3 + 1] = (index * 0.754877) % 1;
    seeds[index * 3 + 2] = (index * 0.56984) % 1;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(options.count * 3), 3));
  geometry.setAttribute("seed", new BufferAttribute(seeds, 3));
  const material = new ShaderMaterial({
    uniforms: {
      uTime: options.clock,
      uCenter: { value: options.center },
      uSpread: { value: new Vector3(...options.spread) },
      uColor: { value: new Color(options.color) },
      uSize: { value: options.size },
      uRise: { value: options.rise ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float uTime;
      uniform vec3 uCenter;
      uniform vec3 uSpread;
      uniform float uSize;
      uniform float uRise;
      varying float vAlpha;
      void main() {
        vec3 offset = (seed - 0.5) * uSpread;
        float life = fract(uTime * 0.25 + seed.x);
        vec3 drift = 0.12 * vec3(sin(uTime * 0.21 + seed.y * 40.0), sin(uTime * 0.17 + seed.z * 23.0), cos(uTime * 0.19 + seed.x * 31.0));
        vec3 steam = vec3(0.02 * sin(life * 9.0 + seed.y * 6.0), life * 0.2, 0.02 * cos(life * 7.0 + seed.z * 6.0));
        vec3 world = uCenter + mix(offset + drift, offset * 0.15 + steam, uRise);
        vec4 view = modelViewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = uSize * (1.0 + uRise * life * 2.0) / max(0.4, -view.z);
        vAlpha = mix(0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 1.3 + seed.z * 30.0)), 0.5 * sin(life * 3.14159), uRise);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float reach = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uColor, vAlpha * smoothstep(1.0, 0.2, reach));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

/** The node of the model with that name, where it is, or null. */
const anchorOf = (model: Object3D, name: string) =>
  model.getObjectByName(name)?.getWorldPosition(new Vector3()) ?? null;

/**
 * Prepares a place.
 *
 * @param model the loaded `place-<lugar>.glb` (a template: copied here, its geometry shared and never changed).
 * @param clock the stage's clock.
 * @param dust how much of the dust to draw (the lower quality tiers use less).
 * @returns the place.
 * @throws when the model has no baked mesh (an old or broken GLB).
 */
export function createBakedRoom(model: Object3D, clock: RoomClock, dust = 1): BakedRoom {
  const root = new Group();
  root.name = "baked-room";
  const copy = model.clone(true);
  const owned = bake(copy, clock, "el lugar");
  root.add(copy);
  model.updateMatrixWorld(true);
  const lamp = anchorOf(model, "anchor-lamp");
  const window = anchorOf(model, "anchor-window");
  let glow: Sprite | null = null;
  if (lamp) {
    const texture = softSpot(ROOM_LIFE.glow.color);
    glow = new Sprite(
      new SpriteMaterial({
        map: texture,
        blending: AdditiveBlending,
        depthWrite: false,
        opacity: ROOM_LIFE.glow.opacity,
      }),
    );
    glow.name = "lamp-glow";
    glow.position.copy(lamp);
    glow.scale.setScalar(ROOM_LIFE.glow.size);
    root.add(glow);
    owned.push(texture, glow.material);
  }
  if (window && dust > 0) {
    // the dust floats where the sun comes in: a little into the room from the window, along the light
    const motes = floatingPoints({
      count: Math.round(ROOM_LIFE.dust.count * dust),
      center: window.clone().addScaledVector(SUN_TRAVEL, 1.6),
      spread: ROOM_LIFE.dust.spread,
      color: ROOM_LIFE.dust.color,
      size: ROOM_LIFE.dust.size,
      rise: false,
      clock,
    });
    motes.name = "dust";
    root.add(motes);
    owned.push(motes.geometry, motes.material);
  }
  return {
    root,
    animate(seconds) {
      if (glow)
        glow.material.opacity =
          ROOM_LIFE.glow.opacity * (0.9 + 0.1 * Math.sin(seconds * 1.4) * Math.sin(seconds * 0.37 + 1));
    },
    dispose() {
      for (const each of owned) each.dispose();
      root.clear();
    },
  };
}
