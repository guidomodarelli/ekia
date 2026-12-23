/** Mounts a movie and draws it frame by frame. Each frame depends only on its instant. */
import { createRoot, extend, flushSync } from "@react-three/fiber";
import * as THREE from "three";
import type { Movie } from "./movie";
import { FRAME_HEIGHT, FRAME_WIDTH } from "./frame";
import { createOverlay } from "./overlay";
import { FONT } from "./pieces";
import { PALETTE } from "./palette";
import { Room } from "./room";
import { Rig, createRenderer, studioEnvironment } from "./stage";

extend(THREE as never);
const MOUNT_TIMEOUT_MS = 30_000;
const FRAME_BYTES = FRAME_WIDTH * FRAME_HEIGHT * 4;

/** Waits for the GPU to finish everything up to `sync` without blocking the page. */
async function finished(gl: WebGL2RenderingContext, sync: WebGLSync) {
  gl.flush();
  while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((resolve) => setTimeout(resolve, 1));
  gl.deleteSync(sync);
}

export async function mountMovie(canvas: HTMLCanvasElement, movie: Movie, samples: number) {
  const fonts = await Promise.all([600, 800].map((weight) => document.fonts.load(`${weight} 40px ${FONT}`, "áéíóúñ¿")));
  if (fonts.some((loaded) => !loaded.length)) throw new Error(`mountMovie: no cargó la fuente ${FONT}.`);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.background); scene.fog = new THREE.Fog(PALETTE.background, 500, 1000);
  scene.environment = studioEnvironment(renderer); scene.environmentIntensity = 0.32;
  const root = createRoot(canvas);
  await root.configure({ gl: renderer, scene, frameloop: "never", size: { width: FRAME_WIDTH, height: FRAME_HEIGHT, top: 0, left: 0 }, dpr: 1, shadows: { type: THREE.PCFShadowMap }, flat: true });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("mountMovie: la escena no terminó de montarse en 30 s.")), MOUNT_TIMEOUT_MS);
    const Ready = () => <group ref={(group) => { if (group) { clearTimeout(timer); setTimeout(resolve, 50); } }} />;
    root.render(<><Rig /><Room />{movie.scenes}<Ready /></>);
  });
  flushSync(() => {});
  renderer.setPixelRatio(1); renderer.setSize(FRAME_WIDTH, FRAME_HEIGHT, false);
  const overlay = createOverlay(movie);
  const draw = createRenderer(renderer, scene, samples, overlay);
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const info = gl.getExtension("WEBGL_debug_renderer_info");

  return {
    /** What draws, to warn when the browser fell back to software. */
    gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    /** Draws an instant and requests its pixels. The returned function delivers them (RGBA, bottom row first) when the GPU is done. */
    capture(time: number) {
      draw(time);
      const buffer = gl.createBuffer()!;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, FRAME_BYTES, gl.STREAM_READ);
      gl.readPixels(0, 0, FRAME_WIDTH, FRAME_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
      return async () => {
        await finished(gl, sync);
        const pixels = new Uint8Array(FRAME_BYTES);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteBuffer(buffer);
        const failure = gl.getError();
        if (failure) throw new Error(`mountMovie:capture: WebGL dio el error ${failure} en ${time.toFixed(3)} s.`);
        return pixels;
      };
    },
  };
}
