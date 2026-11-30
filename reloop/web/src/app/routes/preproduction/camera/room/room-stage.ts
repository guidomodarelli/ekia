/**
 * The camera viewer's 3D in the room: the same contract as today's set (`CameraStage`, `camera-stage.ts`), drawing
 * `room-scene.ts`. Today's set stays as its safety net (`camera-viewer.tsx` goes back to it when this one is too slow
 * or its models do not load).
 *
 * - One WebGL context draws both views on a canvas off the page, each into its own image (`image-pass.ts`), and copies
 *   them to the viewer's two canvases (they get a 2D context).
 * - The guides that teach (the phone, its pyramid, its support, the paths) are the wire set's own (`stage-scene.ts`,
 *   its helpers' layer), drawn sharp on top of the set's view, in Reloop's violet.
 * - The set's view is turned with the mouse or a finger (`createSetObserver`).
 * - Light on weak computers: frames with nothing new are not drawn (with only the room's life, at most 30 a second),
 *   and the quality adapts by itself (`frame-rate-governor.ts`): fewer image pixels, fewer samples, less dust; if even
 *   the lowest tier is too slow, it says so (`onTooSlow`).
 */
import { Light, WebGLRenderer } from "three";
import { createSetObserver, type CameraStage } from "../camera-stage.ts";
import type { ShotPose } from "../shot-plan.ts";
import { HELPERS_LAYER, createStageScene, type StagePalette } from "../stage-scene.ts";
import { createFrameRateGovernor } from "./frame-rate-governor.ts";
import { createImagePass } from "./image-pass.ts";
import { createRoomScene, type RoomModels } from "./room-scene.ts";

/**
 * The quality tiers, best first: image pixels per CSS pixel of each view's canvas (2: sharp on a retina screen, never
 * more than the screen has), samples for the edges and how much dust.
 */
export const ROOM_TIERS = [
  { name: "alta", scale: 2, samples: 4, dust: 1 },
  { name: "media", scale: 1, samples: 2, dust: 0.6 },
  { name: "baja", scale: 0.6, samples: 0, dust: 0 },
] as const;
/** With nothing changing but the room's life, at most this many frames a second. */
const IDLE_FRAMES_PER_SECOND = 30;

/** The room's stage. */
export type RoomStage = CameraStage & {
  /** The quality tier it draws at now (for the viewer's measures). */
  tier(): string;
};

/** Sizes a 2D canvas to its box on the page: its size in device and CSS pixels, or null while it is hidden. */
function fit(canvas: HTMLCanvasElement) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (!width || !height) return null;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight };
}

/** The pose's numbers that change what is seen, to tell a frame with nothing new. */
function poseKey(pose: ShotPose): string {
  const { camera, subject } = pose;
  return [
    ...camera.position,
    ...camera.target,
    pose.outputFov,
    ...subject.position,
    subject.yaw,
    subject.stride,
    subject.rightArm.raise,
    subject.rightArm.elbow,
    subject.leftArm.raise,
    subject.fingers,
    subject.holding,
  ]
    .map((value) => (typeof value === "number" ? value.toFixed(4) : String(value)))
    .join(",");
}

/**
 * Starts the room's 3D on the viewer's canvases.
 *
 * @param canvases the set's and the phone's.
 * @param palette Reloop's colors (`paletteFrom`): the guides', the held object's and the backdrop's.
 * @param models the mannequin, the furniture and the places the shots use, already loaded.
 * @param options whether the room moves by itself (false with reduced motion) and what to do if this computer cannot
 *   draw it fast enough even at the lowest quality.
 * @returns the stage.
 * @throws when WebGL 2 or a 2D context cannot start here, or a model is not the one this code was written for.
 */
export function createRoomStage(
  canvases: { set: HTMLCanvasElement; phone: HTMLCanvasElement },
  palette: StagePalette,
  models: RoomModels,
  options: { motion: boolean; onTooSlow: (tier: string) => void },
): RoomStage {
  const contexts = { set: canvases.set.getContext("2d"), phone: canvases.phone.getContext("2d") };
  if (!contexts.set || !contexts.phone)
    throw new Error("room-stage:createRoomStage el navegador no dio un contexto 2D para los lienzos del visor");
  const offscreen = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas: offscreen, antialias: false, alpha: false });
  renderer.setPixelRatio(1);
  renderer.autoClear = false;

  // the guides: the wire set's phone, pyramid, support and paths (its helpers' layer), without its background
  const guides = createStageScene(palette, models.mannequin);
  guides.scene.background = null;
  guides.scene.traverse((object) => {
    if ((object as Light).isLight) object.layers.enable(HELPERS_LAYER);
  });
  const room = createRoomScene(models, { motion: options.motion, heldColor: palette.prop });
  const observer = createSetObserver(canvases.set);
  let controlsMoved = true;
  observer.controls.addEventListener("change", () => {
    controlsMoved = true;
  });
  const passes = { set: createImagePass(palette.background), phone: createImagePass(palette.background) };
  const governor = createFrameRateGovernor(ROOM_TIERS.length);
  const started = performance.now();
  let lastKey = "";
  let lastRender = 0;
  let gaveUp = false;

  /** Draws one view: the room into its image, the pass to the screen, the guides on top, the copy to its canvas. */
  const drawView = (
    view: "set" | "phone",
    size: { width: number; height: number; cssWidth: number; cssHeight: number },
    left: number,
    glHeight: number,
  ) => {
    const isSet = view === "set";
    const camera = isSet ? observer.camera : guides.phoneCamera;
    const quality = ROOM_TIERS[governor.tier]!;
    const scale = Math.min(quality.scale, size.width / size.cssWidth);
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    renderer.setRenderTarget(
      passes[view].target(
        Math.max(1, Math.round(size.cssWidth * scale)),
        Math.max(1, Math.round(size.cssHeight * scale)),
        quality.samples,
      ),
    );
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    const layers = camera.layers.mask;
    camera.layers.set(0);
    renderer.render(room.scene, camera);
    renderer.setRenderTarget(null);
    renderer.setViewport(left, 0, size.width, size.height);
    renderer.setScissor(left, 0, size.width, size.height);
    renderer.setScissorTest(true);
    passes[view].present(renderer);
    if (isSet) {
      renderer.clearDepth();
      camera.layers.set(HELPERS_LAYER);
      renderer.render(guides.scene, camera);
    }
    camera.layers.mask = layers;
    renderer.setScissorTest(false);
    contexts[view]!.drawImage(
      offscreen,
      left,
      glHeight - size.height,
      size.width,
      size.height,
      0,
      0,
      size.width,
      size.height,
    );
  };

  return {
    showShot(plan) {
      guides.showShot(plan);
      room.showShot(plan);
      observer.frame(plan);
      lastKey = "";
    },
    render(pose) {
      const now = performance.now();
      const decision = governor.frame(now);
      if (decision === "lower") {
        room.setDust(ROOM_TIERS[governor.tier]!.dust);
        lastKey = "";
      } else if (decision === "give-up" && !gaveUp) {
        gaveUp = true;
        options.onTooSlow(ROOM_TIERS[governor.tier]!.name);
        return;
      }
      observer.controls.update();
      const key = poseKey(pose);
      const changed = key !== lastKey || controlsMoved;
      // nothing new and still: no frame; only the room's life: at most IDLE_FRAMES_PER_SECOND
      if (!changed && (!options.motion || now - lastRender < 1000 / IDLE_FRAMES_PER_SECOND - 1)) return;
      lastKey = key;
      controlsMoved = false;
      lastRender = now;
      guides.place(pose);
      room.place(pose, (now - started) / 1000);
      const setSize = fit(canvases.set);
      const phoneSize = fit(canvases.phone);
      const width = (setSize?.width ?? 0) + (phoneSize?.width ?? 0);
      const height = Math.max(setSize?.height ?? 0, phoneSize?.height ?? 0);
      if (!width || !height) return;
      if (offscreen.width !== width || offscreen.height !== height) renderer.setSize(width, height, false);
      if (setSize) drawView("set", setSize, 0, height);
      if (phoneSize) drawView("phone", phoneSize, setSize?.width ?? 0, height);
    },
    tier() {
      return ROOM_TIERS[governor.tier]!.name;
    },
    dispose() {
      observer.controls.dispose();
      room.dispose();
      guides.dispose();
      passes.set.dispose();
      passes.phone.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
