/**
 * The camera viewer's 3D, drawn with Three.js on its two canvases: «Cómo lo grabás» (the set from outside, a 3/4 view
 * from above that frames each shot and can be turned with the mouse or a finger) and «Lo que se ve» (from the phone,
 * 9:16, with the zoom of the edit). The page loads this module only when the viewer opens (`import()`), so Guiones does
 * not download Three.js until then.
 *
 * The mannequin comes from `mannequin.glb` (made in Blender, see `mannequin-model.ts`): `load-camera-stage.ts` loads it
 * with this module and hands it to {@link createCameraStage} already loaded.
 *
 * Its colors are Reloop's tokens, read from the page (they are `oklch()`, which Three.js does not parse: a 2D canvas
 * turns them into sRGB). WebGL 2 (what Three.js draws with), the same in Chromium and WebKit. `dispose` frees the renderers (and their
 * contexts), the controls and every geometry and material.
 */
import { PerspectiveCamera, Vector2, Vector3, WebGLRenderer, type Object3D } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { ShotPlan, ShotPose } from "./shot-plan.ts";
import { HELPERS_LAYER, createStageScene, type StagePalette } from "./stage-scene.ts";

export { loadMannequinModel } from "./mannequin-model.ts";

/** The view of the set: from the front-left and above, so the person, the phone and its path are seen at once. */
const OBSERVER_DIRECTION = new Vector3(-1.25, 0.9, 1.1).normalize();
const OBSERVER_FOV = 38;
/** Room around what happens in the shot, so the head and the phone are never cut. */
const OBSERVER_MARGIN = 1.2;
const LARGEST_PIXEL_RATIO = 2;

/** The 3D of the viewer. */
export interface CameraStage {
  /** Shows a shot: its props and paths, and the view of the set framing it. */
  showShot(plan: ShotPlan): void;
  /** Draws both views as the shot is at one instant. */
  render(pose: ShotPose): void;
  dispose(): void;
}

/** The Reloop tokens the scene uses (ReUI's, in `ui/theme.css`). */
const PALETTE_TOKENS: Record<keyof StagePalette, string> = {
  background: "--background",
  grid: "--border",
  wall: "--muted-foreground",
  body: "--muted-foreground",
  ink: "--foreground",
  accent: "--primary",
  prop: "--muted",
};

/**
 * The scene's colors, from the tokens as they apply under `element` (a `dark` container has the dark ones).
 *
 * @param element where to read them.
 * @returns the palette, as sRGB numbers.
 * @throws when the browser gives no 2D canvas to turn the colors (then the viewer says it cannot show the 3D).
 */
export function paletteFrom(element: HTMLElement): StagePalette {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("camera-stage:paletteFrom el navegador no dio un canvas 2D para leer los colores de Reloop");
  const styles = getComputedStyle(element);
  const colorOf = (token: string): number => {
    const value = styles.getPropertyValue(token).trim();
    if (!value) throw new Error(`camera-stage:paletteFrom falta el token ${token} en ui/theme.css`);
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return (red << 16) | (green << 8) | blue;
  };
  return Object.fromEntries(
    Object.entries(PALETTE_TOKENS).map(([name, token]) => [name, colorOf(token)]),
  ) as unknown as StagePalette;
}

/** Keeps a renderer and its camera the size the canvas has on the page; false while it is hidden. */
function fitToCanvas(renderer: WebGLRenderer, camera: PerspectiveCamera, size: Vector2): boolean {
  const canvas = renderer.domElement;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return false;
  renderer.getSize(size);
  if (size.x !== width || size.y !== height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  return true;
}

/** The view of the set: its camera, the controls that turn it and how it frames a shot. */
export interface SetObserver {
  camera: PerspectiveCamera;
  controls: OrbitControls;
  /** Frames a shot: everything that happens in it, from the front-left and above. */
  frame(plan: ShotPlan): void;
}

/**
 * The camera of «Cómo lo grabás», turned with the mouse or a finger on `canvas`.
 *
 * @param canvas where it listens to the pointer.
 * @returns the camera, its controls and how it frames a shot.
 */
export function createSetObserver(canvas: HTMLCanvasElement): SetObserver {
  const camera = new PerspectiveCamera(OBSERVER_FOV, 1, 0.05, 80);
  camera.layers.enable(HELPERS_LAYER);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.enablePan = false;
  controls.minDistance = 0.8;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.49;
  return {
    camera,
    controls,
    frame(plan) {
      const center = new Vector3(plan.focus.center[0], Math.max(0.6, plan.focus.center[1]), plan.focus.center[2]);
      const fit = plan.focus.radius / Math.sin((OBSERVER_FOV * Math.PI) / 360);
      camera.position.copy(center).addScaledVector(OBSERVER_DIRECTION, fit * OBSERVER_MARGIN + 0.6);
      controls.target.copy(center);
      controls.update();
    },
  };
}

/**
 * Starts the 3D on the viewer's canvases.
 *
 * @param canvases the set's and the phone's.
 * @param palette the colors ({@link paletteFrom}).
 * @param mannequinModel the mannequin's model, already loaded (`loadMannequinModel`).
 * @returns the stage.
 * @throws when WebGL cannot start here (the viewer then says it cannot show the 3D).
 */
export function createCameraStage(
  canvases: { set: HTMLCanvasElement; phone: HTMLCanvasElement },
  palette: StagePalette,
  mannequinModel: Object3D,
): CameraStage {
  const setRenderer = new WebGLRenderer({ canvas: canvases.set, antialias: true });
  const phoneRenderer = new WebGLRenderer({ canvas: canvases.phone, antialias: true });
  for (const renderer of [setRenderer, phoneRenderer])
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LARGEST_PIXEL_RATIO));
  const stage = createStageScene(palette, mannequinModel);
  const { camera: observer, controls, frame } = createSetObserver(canvases.set);
  const canvasSize = new Vector2();

  return {
    showShot(plan) {
      stage.showShot(plan);
      frame(plan);
    },
    render(pose) {
      stage.place(pose);
      controls.update();
      if (fitToCanvas(setRenderer, observer, canvasSize)) setRenderer.render(stage.scene, observer);
      // the phone's canvas is 9:16 on the page (use-reel-frame.ts): its camera takes that shape
      if (fitToCanvas(phoneRenderer, stage.phoneCamera, canvasSize))
        phoneRenderer.render(stage.scene, stage.phoneCamera);
    },
    dispose() {
      controls.dispose();
      stage.dispose();
      for (const renderer of [setRenderer, phoneRenderer]) {
        renderer.dispose();
        renderer.forceContextLoss();
      }
    },
  };
}
