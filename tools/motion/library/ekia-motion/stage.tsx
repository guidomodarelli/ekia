/** Clock of the movie, camera, and rendering by accumulation (true focus, shadows, antialiasing and motion blur). */
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { FRAME_HEIGHT as HEIGHT, FRAME_WIDTH as WIDTH } from "./frame";
import { within, type Span } from "./movie";
import { PALETTE } from "./palette";
import { OVERLAY_TOP } from "./overlay";
import { alignPlanks, roomScene, usePlanks } from "./room";

export { FRAME_HEIGHT, FRAME_WIDTH } from "./frame";
const SHUTTER_SECONDS = 0.5 / 30;
type Update = (time: number) => void;
/** Shots switch on before their contents: that way the first frame already has the right pose. */
const shotUpdates = new Set<Update>(), updates = new Set<Update>();

/** Span of the shot that holds a component: outside it there is nothing to update. */
const ShotSpan = createContext<Span | null>(null);

/** Registers an update that depends only on time, with no state between frames. It runs only while its shot is visible. */
export function useMovie(update: Update, queue = updates) {
  const latest = useRef(update), span = useContext(ShotSpan);
  latest.current = update;
  useEffect(() => {
    const run: Update = (time) => { if (!span || within(time, span)) latest.current(time); };
    queue.add(run);
    return () => void queue.delete(run);
  }, []);
}

export interface View {
  position: readonly number[]; look: readonly number[]; focus?: readonly number[];
  fov?: number; aperture?: number; centerY?: number; roll?: number;
  /** `false`: type only, on the warm black and without the room. */
  floor?: boolean;
  /** Place in the studio [x, z] where the shot happens. */
  place?: readonly number[];
  /** Sharp floor under the feet: only where the character is seen full length. */
  ground?: boolean;
  /** How much wider than the action's the lens of the background is. */
  roomBlur?: number;
  key?: readonly number[]; keyPower?: number; fog?: readonly [number, number];
}
const view: { current: View } = { current: { position: [0, 0, 10], look: [0, 0, 0] } };

/** Shows a shot only during its span and sets its camera. The spans of a movie touch without overlapping. */
export function Shot({ span, camera, children }:
  { span: Span; camera: (time: number) => View; children: ReactNode }) {
  const group = useRef<THREE.Group>(null!);
  useMovie((time) => {
    const active = within(time, span);
    group.current.visible = active;
    if (active) view.current = camera(time);
  }, shotUpdates);
  return <ShotSpan.Provider value={span}><group ref={group}>{children}</group></ShotSpan.Provider>;
}

const FLOOR_FADE = /* glsl */ `
  float fade = 1.0 - smoothstep(1.2, 4.6, length(vFloor));
  gl_FragColor.a = fade;`;

/** Side light, rim light and a floor that melts into the background. */
export function Rig() {
  const key = useRef<THREE.SpotLight>(null!), rim = useRef<THREE.DirectionalLight>(null!);
  const floor = useRef<THREE.Mesh>(null!);
  const planks = usePlanks();
  lights.planks = planks;
  const floorMaterial = useMemo(() => {
    alignPlanks(planks, 40, [0, 0]);
    const material = new THREE.MeshStandardMaterial({ map: planks, color: "#FFC79C", roughness: 0.85, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = "varying vec2 vFloor;\n" + shader.vertexShader
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = position.xy;");
      shader.fragmentShader = "varying vec2 vFloor;\n" + shader.fragmentShader
        .replace("#include <opaque_fragment>", "#include <opaque_fragment>" + FLOOR_FADE);
    };
    return material;
  }, []);
  lights.key = key; lights.floor = floor;
  return <>
    <hemisphereLight args={["#E8F0EC", "#2A1A12", 0.45]} />
    <spotLight ref={key} castShadow color="#FFF2E4" angle={0.62} penumbra={0.9} decay={0}
      shadow-mapSize={[2048, 2048]} shadow-bias={-0.0006} shadow-normalBias={0.02}
      shadow-camera-near={2} shadow-camera-far={22} />
    <directionalLight ref={rim} position={[5, 4.5, -5]} intensity={2.4} color="#6FC4C4" />
    <mesh ref={floor} rotation-x={-Math.PI / 2} receiveShadow renderOrder={-1} material={floorMaterial}>
      <planeGeometry args={[40, 40]} />
    </mesh>
  </>;
}
const lights: { key?: React.RefObject<THREE.SpotLight>; floor?: React.RefObject<THREE.Mesh>; planks?: THREE.Texture } = {};

/** Soft studio reflections: a large side panel and a faint one above. */
export function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  const panel = (color: string, power: number, position: number[], size: number[]) => {
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    material.color.multiplyScalar(power);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), material);
    mesh.position.fromArray(position); mesh.lookAt(0, 0, 0); room.add(mesh);
  };
  room.background = new THREE.Color("#0B0908");
  panel("#FFE8D0", 7, [-6, 3, 3], [4, 6]);
  panel("#E8DDD0", 2, [5, 4, -4], [3, 5]);
  panel("#FFF4E8", 1.6, [0, 7, 1], [6, 6]);
  return new THREE.PMREMGenerator(renderer).fromScene(room, 0.04).texture;
}

const radicalInverse = (index: number, base: number) => {
  let result = 0, fraction = 1 / base;
  for (let rest = index; rest > 0; rest = Math.floor(rest / base), fraction /= base) result += (rest % base) * fraction;
  return result;
};
const disc = (radius01: number, turn: number) => {
  const radius = Math.sqrt(radius01), angle = turn * Math.PI * 2;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
};

const ROOM_WIDTH = WIDTH / 3, ROOM_HEIGHT = HEIGHT / 3, ROOM_SAMPLES = 32;
/** Smooths the already blurred room: removes the dots left by the lens samples. */
const SOFTEN = /* glsl */ `
  uniform sampler2D map; varying vec2 vUv;
  void main() {
    vec3 color = texture2D(map, vUv).rgb; float total = 1.0;
    for (int i = 0; i < 24; i++) {
      float radius = sqrt((float(i) + 0.5) / 24.0), angle = float(i) * 2.39996;
      float share = 1.0 - radius * 0.6;
      color += texture2D(map, vUv + vec2(cos(angle), sin(angle)) * radius * 4.5 / vec2(${ROOM_WIDTH}.0, ${ROOM_HEIGHT}.0)).rgb * share; total += share;
    }
    gl_FragColor = vec4(color / total, 1.0);
  }`;

const COMPOSITE = /* glsl */ `
  uniform sampler2D map, overlay; varying vec2 vUv;
  float hash(vec2 cell) { return fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 color = texture2D(map, vUv).rgb;
    float peak = max(color.r, max(color.g, color.b));
    float start = 0.92;
    if (peak > start) {
      float room = 1.0 - start;
      float squeezed = 1.0 - room * room / (peak - start + room);
      color = mix(color * squeezed / peak, vec3(squeezed), 0.35 * (1.0 - 1.0 / (0.15 * (peak - squeezed) + 1.0)));
    }
    gl_FragColor = linearToOutputTexel(vec4(color, 1.0));
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
    if (vUv.y < OVERLAY_SHARE) {
      vec4 above = texture2D(overlay, vec2(vUv.x, vUv.y / OVERLAY_SHARE));
      gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - above.a) + above.rgb;
    }
  }`;

/** Averages samples of lens, light, pixel and shutter. Returns the function that draws an instant. */
export function createRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, samples: number,
  overlay: { texture: THREE.Texture; update: Update }) {
  const options = { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace };
  const single = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, options);
  // 16 bits hold 48 samples within 2 levels of 255 of a 32-bit sum, and take a third less time.
  const sum = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { ...options, type: THREE.HalfFloatType, depthBuffer: false });
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vertexShader = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
  const quad = (fragmentShader: string, texture: THREE.Texture, extra: object, weight = 1 / samples, uniforms: object = {}) => {
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, depthTest: false, depthWrite: false,
      uniforms: { map: { value: texture }, weight: { value: weight }, ...uniforms }, ...extra });
    const holder = new THREE.Scene();
    holder.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    return holder;
  };
  const ADD = "uniform sampler2D map; uniform float weight; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb * weight, 1.0); }";
  const adding = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true };
  const add = quad(ADD, single.texture, adding);
  const roomSingle = new THREE.WebGLRenderTarget(ROOM_WIDTH, ROOM_HEIGHT, options);
  const roomSum = new THREE.WebGLRenderTarget(ROOM_WIDTH, ROOM_HEIGHT, { ...options, type: THREE.HalfFloatType, depthBuffer: false });
  const roomSoft = new THREE.WebGLRenderTarget(ROOM_WIDTH, ROOM_HEIGHT, { ...options, depthBuffer: false });
  const addRoom = quad(ADD, roomSingle.texture, adding, 1 / ROOM_SAMPLES), soften = quad(SOFTEN, roomSum.texture, {});
  const output = quad(COMPOSITE, sum.texture, { defines: { OVERLAY_SHARE: (1 - OVERLAY_TOP / HEIGHT).toFixed(8) } }, 1, { overlay: { value: overlay.texture } });
  const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 200);
  const plain = new THREE.Color(PALETTE.background);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), target = new THREE.Vector3();
  renderer.autoClear = false;

  /** Aims the camera of one sample: point of the lens, focus and subpixel. */
  const aim = (shot: View, index: number, aperture: number, place: readonly number[]) => {
    const [lensX, lensY] = disc(radicalInverse(index, 2), radicalInverse(index, 3));
    camera.fov = shot.fov ?? 30; camera.updateProjectionMatrix();
    camera.position.fromArray(shot.position as number[]);
    camera.up.set(Math.sin(shot.roll ?? 0), Math.cos(shot.roll ?? 0), 0);
    camera.lookAt(target.fromArray(shot.look as number[]));
    const focus = target.fromArray((shot.focus ?? shot.look) as number[]).sub(camera.position)
      .dot(camera.getWorldDirection(up));
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    camera.position.addScaledVector(right, lensX * aperture).addScaledVector(up, lensY * aperture);
    camera.position.x += place[0]; camera.position.z += place[1];
    const matrix = camera.projectionMatrix.elements;
    matrix[8] -= (matrix[0] * lensX * aperture) / focus + (radicalInverse(index, 11) - 0.5) * 2 / WIDTH;
    matrix[9] -= (matrix[5] * lensY * aperture) / focus + (radicalInverse(index, 13) - 0.5) * 2 / HEIGHT;
    matrix[9] -= (HEIGHT / 2 - (shot.centerY ?? 795)) / (HEIGHT / 2);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
  };
  let roomShown = "";
  /**
   * Draws the studio behind the frame. Nothing moves in it, so its shadows are computed only once
   * and, while the camera is still, the background of the previous frame is reused.
   */
  const drawRoom = (time: number) => {
    const views = Array.from({ length: ROOM_SAMPLES }, (_, i) => {
      const instant = time + (i / ROOM_SAMPLES) * SHUTTER_SECONDS;
      for (const update of shotUpdates) update(instant);
      return view.current;
    });
    if (views.some((shot) => shot.floor === false)) return;
    const wanted = JSON.stringify(views);
    if (wanted === roomShown) return;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = roomShown === "";
    roomShown = wanted;
    renderer.setRenderTarget(roomSum); renderer.setClearColor(0x000000, 0); renderer.clear();
    views.forEach((shot, i) => {
      aim(shot, i + 1, (shot.aperture ?? 0.05) * (shot.roomBlur ?? 2), shot.place ?? [0, 0]);
      renderer.setRenderTarget(roomSingle); renderer.clear(); renderer.render(roomScene, camera);
      renderer.setRenderTarget(roomSum); renderer.render(addRoom, flat);
    });
    renderer.setRenderTarget(roomSoft); renderer.clear(); renderer.render(soften, flat);
  };

  return (time: number) => {
    overlay.update(time);
    drawRoom(time);
    renderer.shadowMap.autoUpdate = true;
    renderer.setRenderTarget(sum);
    renderer.setClearColor(0x000000, 0); renderer.clear();
    for (let i = 0; i < samples; i++) {
      const index = i + 1;
      const instant = Math.max(0, time + (samples > 1 ? (i / samples) * SHUTTER_SECONDS : 0));
      for (const update of shotUpdates) update(instant);
      for (const update of updates) update(instant);
      const shot = view.current, aperture = shot.aperture ?? 0.05;
      const [lightX, lightY] = disc(radicalInverse(index, 5), radicalInverse(index, 7));
      aim(shot, index, aperture, [0, 0]);

      const key = lights.key!.current!;
      const from = shot.key ?? [-5.5, 6.5, 5];
      key.position.set(from[0] + lightX * 0.75, from[1] + lightY * 0.75, from[2] - lightX * 0.4);
      key.target.position.set(shot.look[0], 0.8, shot.look[2]); key.target.updateMatrixWorld();
      key.intensity = shot.keyPower ?? 3.1;
      lights.floor!.current!.visible = shot.floor !== false && shot.ground === true;
      alignPlanks(lights.planks!, 40, shot.place ?? [0, 0]);
      scene.background = shot.floor === false ? plain : roomSoft.texture;
      const [near, far] = shot.fog ?? [500, 1000];
      (scene.fog as THREE.Fog).near = near; (scene.fog as THREE.Fog).far = far;

      renderer.setRenderTarget(single);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(sum);
      renderer.render(add, flat);
    }
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(output, flat);
  };
}
