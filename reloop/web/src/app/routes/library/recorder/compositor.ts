/**
 * The live mix of «Nuevo video»: the screen and the camera bubble merged into a single video while you record. The
 * bubble stays in the corner and at the size you pick (it moves smoothly), and the video comes out with the exact
 * shape of what you recorded.
 *
 * Chromium reads frames with `MediaStreamTrackProcessor` and writes them with `MediaStreamTrackGenerator` (fast path);
 * Safari and the rest draw the same on a `<canvas>` and record its stream. A Worker's clock emits 30 frames per second,
 * so it keeps running with the tab in the background. The size is fixed when recording starts: if the recorded window
 * changes size, it is fitted inside without breaking the file.
 */

/** The camera bubble's size: normal, small or hidden (it fades out). */
export type CameraSize = "normal" | "small" | "hidden";
/** The bubble's corner: top/bottom (t/b) and left/right (l/r). */
export type CameraCorner = "bl" | "br" | "tr" | "tl";
/** Where the bubble goes, read on every frame. */
export interface BubbleLayout {
  size: CameraSize;
  corner: CameraCorner;
}

/** Chromium's frame APIs (not in TypeScript's DOM library yet). */
interface FrameApis {
  MediaStreamTrackProcessor: new (init: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };
  MediaStreamTrackGenerator: new (init: { kind: "video" }) => MediaStreamTrack & {
    writable: WritableStream<VideoFrame>;
  };
}

type Source = { image: CanvasImageSource; width: number; height: number };
type Bubble = { x: number; y: number; diameter: number; alpha: number };
type Drawing = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const FRAME_MS = 33;
/*
 * The colors burned into the recorded video's pixels (not the page's interface, so not ReUI's tokens: the file keeps
 * them whatever theme Reloop has later): the bands around a screen that does not fill the frame, and the bubble's ring
 * with its shadow.
 */
const LETTERBOX_COLOR = "#0d0d0f";
const BUBBLE_RING_COLOR = "#f1f0f7";
const BUBBLE_SHADOW_COLOR = "rgba(0,0,0,.32)";
const MAX_SCREEN = { width: 1920, height: 1080 };
const MAX_CAMERA_SIDE = 1280;

/** Whether this browser has the fast path (Chromium). */
function frameApis(): FrameApis | null {
  const host = globalThis as unknown as Partial<FrameApis> & { VideoFrame?: unknown; OffscreenCanvas?: unknown };
  return host.MediaStreamTrackProcessor && host.MediaStreamTrackGenerator && host.VideoFrame && host.OffscreenCanvas
    ? (host as FrameApis)
    : null;
}

/** Mixes the screen and the camera into one track (`track`), the one the recorder records. */
export class Compositor {
  readonly track: MediaStreamTrack;
  width = 0;
  height = 0;
  /** Called on every frame (the recording's clock and its thumbnail). */
  onTick: (() => void) | null = null;
  /** Called when the size changes (the preview takes the recording's shape). */
  onSize: ((width: number, height: number) => void) | null = null;

  private readonly cameraTrack: MediaStreamTrack | null;
  private readonly cameraOnly: boolean;
  private readonly layout: () => BubbleLayout;
  private readonly fast: FrameApis | null;
  private readonly frames: Record<string, VideoFrame> = {};
  private readonly readers: ReadableStreamDefaultReader<VideoFrame>[] = [];
  private readonly elements: Record<string, HTMLVideoElement> = {};
  private writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
  private generator: (MediaStreamTrack & { writable: WritableStream<VideoFrame> }) | null = null;
  private canvas: HTMLCanvasElement | OffscreenCanvas;
  private drawing: Drawing;
  private readonly clock: Worker;
  private locked = false;
  private paused = false;
  private dead = false;
  private startedAt = performance.now();
  private lastFrameAt = 0;
  private bubble: Bubble | null = null;

  /**
   * @param screenTrack the screen's video track, or null (camera only).
   * @param cameraTrack the camera's video track, or null (screen only, or the camera goes in the floating window).
   * @param layout where the bubble goes now.
   */
  constructor(screenTrack: MediaStreamTrack | null, cameraTrack: MediaStreamTrack | null, layout: () => BubbleLayout) {
    this.cameraTrack = cameraTrack;
    this.cameraOnly = !screenTrack;
    this.layout = layout;
    this.fast = frameApis();
    if (this.fast) {
      for (const [key, track] of [
        ["s", screenTrack],
        ["c", cameraTrack],
      ] as const)
        if (track) this.read(key, track, this.fast);
      this.generator = new this.fast.MediaStreamTrackGenerator({ kind: "video" });
      this.writer = this.generator.writable.getWriter();
      this.track = this.generator;
      this.canvas = new OffscreenCanvas(2, 2);
    } else {
      for (const [key, track] of [
        ["s", screenTrack],
        ["c", cameraTrack],
      ] as const)
        if (track) {
          const video = document.createElement("video");
          video.muted = true;
          video.playsInline = true;
          video.srcObject = new MediaStream([track]);
          void video
            .play()
            .catch((playError: unknown) => console.warn("Compositor: el video fuente no arrancó", playError));
          this.elements[key] = video;
        }
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 2;
      this.canvas = canvas;
      const stream = canvas.captureStream(30);
      const [canvasTrack] = stream.getVideoTracks();
      if (!canvasTrack) throw new Error("Compositor: el navegador no dio la pista de video del canvas");
      this.track = canvasTrack;
    }
    this.drawing = this.context2d();
    this.clock = new Worker(
      URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${FRAME_MS})`], { type: "text/javascript" })),
    );
    this.clock.addEventListener("message", () => this.tick());
  }

  private context2d(): Drawing {
    const drawing = this.canvas.getContext("2d", { alpha: false }) as Drawing | null;
    if (!drawing) throw new Error("Compositor: el navegador no dio un contexto 2D para mezclar el video");
    return drawing;
  }

  private read(key: "s" | "c", track: MediaStreamTrack, apis: FrameApis): void {
    const reader = new apis.MediaStreamTrackProcessor({ track }).readable.getReader();
    this.readers.push(reader);
    void (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (this.dead) {
          value.close();
          break;
        }
        const previous = this.frames[key];
        this.frames[key] = value;
        previous?.close();
      }
    })().catch((readError: unknown) => console.warn(`Compositor: dejó de leer la pista ${key}`, readError));
  }

  /** The last frame of the screen (s) or the camera (c). */
  private source(key: "s" | "c"): Source | null {
    if (this.fast) {
      const frame = this.frames[key];
      return frame ? { image: frame, width: frame.displayWidth, height: frame.displayHeight } : null;
    }
    const video = this.elements[key];
    return video && video.videoWidth ? { image: video, width: video.videoWidth, height: video.videoHeight } : null;
  }

  /** Screen: up to 1920×1080; camera only: up to 1280 per side; always even sizes. */
  private targetSize(): [number, number] | null {
    const source = this.source(this.cameraOnly ? "c" : "s");
    if (!source || !source.width || !source.height) return null;
    const scale = this.cameraOnly
      ? Math.min(1, MAX_CAMERA_SIDE / Math.max(source.width, source.height))
      : Math.min(1, MAX_SCREEN.width / source.width, MAX_SCREEN.height / source.height);
    return [
      Math.max(2, Math.round((source.width * scale) / 2) * 2),
      Math.max(2, Math.round((source.height * scale) / 2) * 2),
    ];
  }

  private setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.bubble = null;
    if (this.fast) this.canvas = new OffscreenCanvas(width, height);
    else {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.drawing = this.context2d();
    this.onSize?.(width, height);
  }

  private tick(): void {
    if (this.dead || this.paused) return;
    if (!this.locked || !this.width) {
      const size = this.targetSize();
      if (!size) return;
      if (size[0] !== this.width || size[1] !== this.height) this.setSize(size[0], size[1]);
    }
    const now = performance.now();
    this.draw(now);
    if (this.fast && this.writer && (this.writer.desiredSize ?? 0) > 0) {
      try {
        const frame = new VideoFrame(this.canvas, { timestamp: Math.round((now - this.startedAt) * 1000) });
        this.writer.write(frame).catch(() => frame.close());
      } catch (frameError) {
        console.warn("Compositor: no se pudo emitir un cuadro", frameError);
      }
    }
    this.onTick?.();
  }

  private draw(now: number): void {
    const drawing = this.drawing,
      width = this.width,
      height = this.height;
    const elapsed = this.lastFrameAt ? Math.min(120, now - this.lastFrameAt) : 0;
    this.lastFrameAt = now;
    if (this.cameraOnly) {
      const camera = this.source("c");
      if (!camera) return;
      const scale = Math.max(width / camera.width, height / camera.height),
        sourceWidth = width / scale,
        sourceHeight = height / scale;
      drawing.drawImage(
        camera.image,
        (camera.width - sourceWidth) / 2,
        (camera.height - sourceHeight) / 2,
        sourceWidth,
        sourceHeight,
        0,
        0,
        width,
        height,
      );
      return;
    }
    const screen = this.source("s");
    if (!screen) return;
    const scale = Math.min(width / screen.width, height / screen.height),
      drawWidth = screen.width * scale,
      drawHeight = screen.height * scale;
    if (drawWidth < width - 0.5 || drawHeight < height - 0.5) {
      drawing.fillStyle = LETTERBOX_COLOR;
      drawing.fillRect(0, 0, width, height);
    }
    drawing.drawImage(screen.image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    if (this.cameraTrack) this.drawBubble(elapsed);
  }

  /** Where and how big the bubble goes (center and diameter). */
  private bubbleTarget(): Bubble {
    const { size, corner } = this.layout();
    const short = Math.min(this.width, this.height),
      margin = Math.round(short * 0.035),
      diameter = Math.round(short * (size === "small" ? 0.16 : 0.26)),
      hidden = size === "hidden";
    return {
      x: corner[1] === "l" ? margin + diameter / 2 : this.width - margin - diameter / 2,
      y: corner[0] === "t" ? margin + diameter / 2 : this.height - margin - diameter / 2,
      diameter: hidden ? diameter * 0.55 : diameter,
      alpha: hidden ? 0 : 1,
    };
  }

  /** The bubble moves and resizes with a smooth transition (~0.2 s). */
  private drawBubble(elapsed: number): void {
    const target = this.bubbleTarget();
    const bubble = (this.bubble ??= { ...target });
    const ease = elapsed ? 1 - Math.exp(-elapsed / 65) : 1;
    for (const key of ["x", "y", "diameter", "alpha"] as const) bubble[key] += (target[key] - bubble[key]) * ease;
    const camera = this.source("c");
    if (!camera || bubble.alpha < 0.02) return;
    const drawing = this.drawing,
      { x, y, diameter, alpha } = bubble,
      radius = diameter / 2,
      ring = Math.max(2, diameter * 0.022),
      side = Math.min(camera.width, camera.height);
    drawing.save();
    drawing.globalAlpha = Math.min(1, alpha);
    drawing.shadowColor = BUBBLE_SHADOW_COLOR;
    drawing.shadowBlur = diameter * 0.07;
    drawing.shadowOffsetY = diameter * 0.015;
    drawing.beginPath();
    drawing.arc(x, y, radius, 0, Math.PI * 2);
    drawing.fillStyle = BUBBLE_RING_COLOR;
    drawing.fill();
    drawing.shadowColor = "transparent";
    drawing.shadowBlur = 0;
    drawing.shadowOffsetY = 0;
    drawing.beginPath();
    drawing.arc(x, y, radius - ring, 0, Math.PI * 2);
    drawing.clip();
    drawing.drawImage(
      camera.image,
      (camera.width - side) / 2,
      (camera.height - side) / 2,
      side,
      side,
      x - radius + ring,
      y - radius + ring,
      diameter - 2 * ring,
      diameter - 2 * ring,
    );
    drawing.restore();
  }

  /** Fixes the size: from now on a resized window is fitted inside. */
  lock(): void {
    this.locked = true;
  }

  resetClock(): void {
    this.startedAt = performance.now();
    this.lastFrameAt = 0;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  /**
   * The thumbnail: the frame exactly as it was recorded (with the camera).
   *
   * @param maxWidth the thumbnail's width at most.
   * @returns a JPEG, or null if nothing was drawn yet.
   */
  async snapshot(maxWidth = 640): Promise<Blob | null> {
    if (!this.width || this.dead) return null;
    const scale = Math.min(1, maxWidth / this.width),
      canvas = document.createElement("canvas");
    canvas.width = Math.round(this.width * scale);
    canvas.height = Math.round(this.height * scale);
    canvas.getContext("2d")?.drawImage(this.canvas, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  }

  stop(): void {
    if (this.dead) return;
    this.dead = true;
    this.clock.terminate();
    if (this.fast) {
      for (const reader of this.readers) void reader.cancel().catch(() => undefined);
      for (const frame of Object.values(this.frames)) frame.close();
      void this.writer?.close().catch(() => undefined);
      this.generator?.stop();
    } else {
      for (const video of Object.values(this.elements)) video.srcObject = null;
      this.track.stop();
    }
  }
}
