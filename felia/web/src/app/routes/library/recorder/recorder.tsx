/**
 * «Nuevo video»: record the screen, the camera or both from the library, and upload it. Step 1 asks what to record and
 * where to save it; step 2 shows how it will look (the bubble's corner and size); then a countdown, the recording
 * with its bar (in the page and in Chrome's floating window, which does not show in the video when you record a
 * window or a tab) and, when finished, the MP4 is put in order, uploaded and its page opens with the link copied.
 *
 * Ported from the old page's `rec.js` with the same behavior; the mix lives in `compositor.ts`, the bar in
 * `recording-bar.ts` and the upload in `upload.ts`.
 */
import { For, Match, Show, Switch, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { ApiClient } from "../../../api/api-client.ts";
import type { Folder } from "../../../api/queries/library.ts";
import { messageForPerson } from "../../../components/api-error-notice.tsx";
import type { Dialogs } from "../dialogs.tsx";
import { copyText, videoLink } from "../../../lib/share.ts";
import { formatDuration } from "../library-format.ts";
import { loadClassicScript } from "../load-classic-script.ts";
import type { Toaster } from "../toaster.tsx";
import { Compositor, type CameraCorner, type CameraSize } from "./compositor.ts";
import { BAR_CSS, PIP_CSS, barHtml, paintBar, wireBar, type BarAction } from "./recording-bar.ts";
import { createUploadJob, uploadRecording, type UploadJob } from "./upload.ts";
import styles from "./recorder.module.css";

/** What is recorded: screen and camera, only the screen, only the camera. */
type RecordMode = "both" | "screen" | "cam";
type Surface = "monitor" | "window" | "browser";
type Phase = "idle" | "setup" | "ready" | "countdown" | "recording";

const CORNERS: readonly CameraCorner[] = ["bl", "br", "tr", "tl"];
const SURFACE_NAMES: Record<Surface, string> = { monitor: "Pantalla completa", window: "Ventana", browser: "Pestaña" };
const SETTINGS_KEY = "recorder_settings";
const VIDEO_TYPES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1.4d0028,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4;codecs=avc1,opus",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];
const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const PIP_BAR_HEIGHT = 52;
const PIP_BUBBLE_HEIGHT = 222;
const THUMBNAIL_AFTER_SECONDS = 2.5;
const COUNTDOWN_FROM = 3;

/** Whether this device can record its screen (computers; not phones). */
const canRecordScreen = (): boolean =>
  !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

interface Settings {
  mode: RecordMode;
  size: CameraSize;
  corner: CameraCorner;
}

function readSettings(): Settings {
  const settings: Settings = { mode: canRecordScreen() ? "both" : "cam", size: "normal", corner: "bl" };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") as Partial<Settings>;
    if (saved.size === "normal" || saved.size === "small") settings.size = saved.size;
    if (saved.corner && CORNERS.includes(saved.corner)) settings.corner = saved.corner;
    if ((saved.mode === "both" || saved.mode === "screen" || saved.mode === "cam") && canRecordScreen())
      settings.mode = saved.mode;
  } catch (readError) {
    console.warn("recorder:readSettings no pudo leer felia_cam", readError);
  }
  return settings;
}

/** One recording, from «Elegir qué grabar» until it is uploaded or thrown away. */
interface Session {
  mode: RecordMode;
  title: string;
  folder: string | null;
  streams: MediaStream[];
  screen: MediaStream | null;
  camera: MediaStream | null;
  mic: MediaStream | null;
  surface: Surface;
  /** Full screen with camera: the camera goes in the circle under the floating bar (it is recorded with the screen). */
  cameraInFloatingWindow: boolean;
  compositor: Compositor;
  audioContext: AudioContext | null;
  audioTrack: MediaStreamTrack | null;
  videoRecorder: MediaRecorder | null;
  audioRecorder: MediaRecorder | null;
  videoChunks: Blob[];
  audioChunks: Blob[];
  accumulated: number;
  segmentStart: number;
  finalDuration: number | null;
  discarded: boolean;
  thumbnail: Blob | null;
  thumbnailBusy: boolean;
  floatingWindow: Window | null;
  lastSize: CameraSize;
  clock: string;
}

/** What the upload sheet shows. */
interface UploadView {
  label: string;
  heading: string;
  percent: number;
  text: string;
  failed: boolean;
}

/** Document Picture-in-Picture (Chromium), not in TypeScript's DOM library yet. */
interface FloatingWindowApi {
  requestWindow(options: { width: number; height: number; preferInitialWindowPlacement?: boolean }): Promise<Window>;
}
const floatingWindowApi = (): FloatingWindowApi | null =>
  (window as { documentPictureInPicture?: FloatingWindowApi }).documentPictureInPicture ?? null;

/** Waits until a recorder delivered its last piece (at most 4 s). */
const stopped = (recorder: MediaRecorder | null): Promise<void> =>
  !recorder || recorder.state === "inactive"
    ? Promise.resolve()
    : new Promise((resolve) => {
        recorder.addEventListener("stop", () => setTimeout(resolve, 50), { once: true });
        setTimeout(resolve, 4000);
      });

/**
 * Checks that the finished MP4 opens and can be seeked to the end.
 *
 * @param file the finished file.
 * @param duration the duration it should have, in seconds.
 * @returns whether it plays to the end.
 */
function playsToTheEnd(file: Blob, duration: number): Promise<boolean> {
  return new Promise((resolve) => {
    const video = document.createElement("video"),
      address = URL.createObjectURL(file);
    let done = false;
    const end = (playable: boolean) => {
      if (done) return;
      done = true;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(address);
      resolve(playable);
    };
    video.muted = true;
    video.preload = "auto";
    video.addEventListener("error", () => end(false));
    video.addEventListener("loadedmetadata", () => {
      if (!Number.isFinite(video.duration) || Math.abs(video.duration - duration) > 1.5) return end(false);
      video.currentTime = Math.max(0, video.duration - 0.5);
    });
    video.addEventListener("seeked", () => end(!video.error));
    setTimeout(() => end(false), 10000);
    video.src = address;
  });
}

/** What the recorder needs from the page. */
export interface RecorderDeps {
  api: ApiClient;
  toaster: Toaster;
  dialogs: Dialogs;
  folders: () => Folder[];
  /** Opens the uploaded video's page (with the router). */
  openAddress: (address: string) => void;
}

/**
 * Creates the recorder.
 *
 * @param deps the client, the notices, the dialogs and the folders (for «Se guarda en»).
 * @returns `openSetup` (the «Nuevo video» button), `isRecording` and `RecorderHost`, which the page renders once.
 */
export function createRecorder(deps: RecorderDeps) {
  const settings = readSettings();
  const [phase, setPhase] = createSignal<Phase>("idle");
  const [mode, setMode] = createSignal<RecordMode>(settings.mode);
  const [cameraSize, setCameraSizeSignal] = createSignal<CameraSize>(settings.size);
  const [corner, setCornerSignal] = createSignal<CameraCorner>(settings.corner);
  const [facing, setFacing] = createSignal<"user" | "environment">("user");
  const [countdown, setCountdown] = createSignal(0);
  const [previewShape, setPreviewShape] = createSignal<{ width: number; height: number } | null>(null);
  const [upload, setUpload] = createSignal<UploadView | null>(null);
  const [recordingMessage, setRecordingMessage] = createSignal<"camera" | "floating" | "floatingClosed" | "comeBack">(
    "comeBack",
  );
  const [floatingOpen, setFloatingOpen] = createSignal(false);
  const [title, setTitle] = createSignal("");
  const [withMic, setWithMic] = createSignal(true);
  const [withSystemAudio, setWithSystemAudio] = createSignal(true);
  const [destination, setDestination] = createSignal("");
  let session: Session | null = null;
  let uploading = false;
  let failedJob: UploadJob | null = null;
  let previewVideo: HTMLVideoElement | undefined;
  let liveVideo: HTMLVideoElement | undefined;
  let barHost: HTMLDivElement | undefined;

  const saveSettings = () => {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ size: cameraSize() === "hidden" ? "normal" : cameraSize(), corner: corner(), mode: mode() }),
      );
    } catch (writeError) {
      console.warn("recorder:saveSettings no pudo guardar felia_cam", writeError);
    }
  };
  /** Tells Felia's log what went wrong with a recording (as the old page did), and the console. */
  const report = (message: string) => {
    console.warn(`recorder: ${message}`);
    const entry = { msg: message, ua: navigator.userAgent, w: screen.width, h: screen.height };
    // the log keeps the body as text (up to 4000 characters): it goes as JSON, without a schema
    void deps.api
      .call(
        deps.api.rpc.api.log.$post(undefined, {
          headers: { "content-type": "application/json" },
          init: { body: JSON.stringify(entry) },
        }),
      )
      .catch((logError: unknown) => console.warn("recorder:report no pudo escribir en /api/log", logError));
  };
  const elapsed = () =>
    session
      ? session.accumulated +
        (session.videoRecorder?.state === "recording" ? (Date.now() - session.segmentStart) / 1000 : 0)
      : 0;
  const bars = (): HTMLElement[] => [
    ...(barHost ? [...barHost.querySelectorAll<HTMLElement>(".rb")] : []),
    ...(session?.floatingWindow ? [...session.floatingWindow.document.querySelectorAll<HTMLElement>(".rb")] : []),
  ];
  const paintBars = () => {
    const state = {
      paused: session?.videoRecorder?.state === "paused",
      cameraSize: cameraSize(),
      corner: corner(),
      clock: session?.clock ?? "",
    };
    for (const bar of bars()) paintBar(bar, state);
    session?.floatingWindow?.document
      .querySelectorAll<HTMLElement>(".hit")
      .forEach((hit) => hit.classList.toggle("on", hit.dataset["c"] === corner()));
  };
  const setCameraSize = (size: CameraSize) => {
    if (size !== "hidden" && session) session.lastSize = size;
    setCameraSizeSignal(size);
    saveSettings();
    paintBars();
  };
  const setCorner = (next: CameraCorner) => {
    setCornerSignal(next);
    saveSettings();
    paintBars();
  };
  const layout = () => ({ size: cameraSize(), corner: corner() });
  const getCamera = () =>
    navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: facing() },
    });

  function cleanup(): void {
    const current = session;
    if (!current) return;
    try {
      current.compositor.stop();
    } catch (stopError) {
      console.warn("recorder:cleanup el compositor no paró limpio", stopError);
    }
    for (const stream of current.streams) for (const track of stream.getTracks()) track.stop();
    void current.audioContext?.close().catch(() => undefined);
    current.floatingWindow?.close();
    current.floatingWindow = null;
    setFloatingOpen(false);
    if (previewVideo) previewVideo.srcObject = null;
    if (liveVideo) liveVideo.srcObject = null;
    setPhase("idle");
    setCountdown(0);
    document.title = "Videos | Felia";
  }
  const cancel = () => {
    cleanup();
    session = null;
  };

  // ---------- step 1: what we record ----------
  async function chooseSource(
    videoTitle: string,
    folder: string | null,
    recordMic: boolean,
    recordSystemAudio: boolean,
  ) {
    const current: Partial<Session> & { streams: MediaStream[] } = { streams: [] };
    try {
      let screenStream: MediaStream | null = null;
      let surface: Surface = "monitor";
      if (mode() !== "cam") {
        const CaptureControllerType = (
          window as { CaptureController?: new () => { setFocusBehavior(b: string): void } }
        ).CaptureController;
        const controller = CaptureControllerType ? new CaptureControllerType() : undefined;
        const options = {
          video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } },
          audio: recordSystemAudio,
          selfBrowserSurface: "exclude",
          ...(controller ? { controller } : {}),
        } as DisplayMediaStreamOptions;
        try {
          screenStream = await navigator.mediaDevices.getDisplayMedia(options);
        } catch (displayError) {
          if ((displayError as Error).name === "NotAllowedError") throw displayError;
          report(`gDM con límites falló: ${(displayError as Error).message}`);
          screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: recordSystemAudio });
        }
        try {
          controller?.setFocusBehavior("no-focus-change"); // so it does not take you out of Felia
        } catch (focusError) {
          console.warn("recorder: setFocusBehavior no está en este navegador", focusError);
        }
        current.streams.push(screenStream);
        const [screenTrack] = screenStream.getVideoTracks();
        const trackSettings = (screenTrack ? screenTrack.getSettings() : {}) as { displaySurface?: Surface };
        surface = trackSettings.displaySurface ?? "monitor";
        screenTrack?.addEventListener("ended", () => {
          // Chrome's «Dejar de compartir»
          if (!session) return;
          if (session.videoRecorder) stop();
          else cancel();
        });
      }
      let cameraStream: MediaStream | null = null;
      if (mode() !== "screen") {
        cameraStream = await getCamera().catch((cameraError: unknown) => {
          report(`cámara: ${(cameraError as Error).name} ${(cameraError as Error).message}`);
          return null;
        });
        if (cameraStream) current.streams.push(cameraStream);
        else if (mode() === "cam") throw new Error("no se pudo abrir la cámara");
        else deps.toaster.show("No se pudo abrir la cámara: sigue solo la pantalla");
      }
      let micStream: MediaStream | null = null;
      if (recordMic) {
        micStream = await navigator.mediaDevices
          .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
          .catch((micError: unknown) => {
            report(`micrófono: ${(micError as Error).message}`);
            deps.toaster.show("No se pudo abrir el micrófono: el video va sin tu voz");
            return null;
          });
        if (micStream) current.streams.push(micStream);
      }
      const cameraInFloatingWindow = surface === "monitor" && !!cameraStream && mode() !== "cam";
      session = {
        mode: mode(),
        title: videoTitle,
        folder,
        streams: current.streams,
        screen: screenStream,
        camera: cameraStream,
        mic: micStream,
        surface,
        cameraInFloatingWindow,
        compositor: new Compositor(
          screenStream?.getVideoTracks()[0] ?? null,
          cameraInFloatingWindow ? null : (cameraStream?.getVideoTracks()[0] ?? null),
          layout,
        ),
        audioContext: null,
        audioTrack: null,
        videoRecorder: null,
        audioRecorder: null,
        videoChunks: [],
        audioChunks: [],
        accumulated: 0,
        segmentStart: 0,
        finalDuration: null,
        discarded: false,
        thumbnail: null,
        thumbnailBusy: false,
        floatingWindow: null,
        lastSize: cameraSize() === "hidden" ? "normal" : cameraSize(),
        clock: "",
      };
      window.focus();
      showReady();
    } catch (startError) {
      for (const stream of current.streams) for (const track of stream.getTracks()) track.stop();
      cancel();
      if ((startError as Error).name !== "NotAllowedError") {
        deps.toaster.error(`No se pudo empezar: ${(startError as Error).message}`);
        report(`go: ${(startError as Error).name} ${(startError as Error).message}`);
      }
    }
  }

  // ---------- step 2: this is how it will look ----------
  function showReady(): void {
    if (!session) return;
    const compositor = session.compositor;
    compositor.onSize = (width, height) => setPreviewShape({ width, height });
    setPreviewShape(compositor.width ? { width: compositor.width, height: compositor.height } : null);
    setPhase("ready");
    connectPreview(); // after «Cambiar cámara» the preview is already there; the first time its ref connects it
  }
  function connectPreview(): void {
    if (previewVideo && session) previewVideo.srcObject = new MediaStream([session.compositor.track]);
  }
  async function flipCamera(): Promise<void> {
    if (!session) return;
    setFacing((current) => (current === "user" ? "environment" : "user"));
    try {
      const camera = await getCamera();
      const old = session.camera;
      for (const track of old?.getTracks() ?? []) track.stop();
      session.streams = session.streams.filter((stream) => stream !== old);
      session.camera = camera;
      session.streams.push(camera);
      session.compositor.stop();
      session.compositor = new Compositor(null, camera.getVideoTracks()[0] ?? null, layout);
      showReady();
    } catch (flipError) {
      setFacing((current) => (current === "user" ? "environment" : "user"));
      console.warn("recorder:flipCamera", flipError);
      deps.toaster.show("No se pudo cambiar de cámara");
    }
  }

  // ---------- recording ----------
  function makeRecorder(
    stream: MediaStream,
    types: readonly string[],
    bitsPerSecond: number,
    sink: Blob[],
    onStop?: () => void,
  ): MediaRecorder {
    const problems: string[] = [];
    const start = (recorder: MediaRecorder) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size) sink.push(event.data);
      };
      if (onStop) recorder.onstop = onStop;
      recorder.start(1000);
      return recorder;
    };
    for (const type of [...new Set(types)].filter((item) => MediaRecorder.isTypeSupported(item))) {
      try {
        const recorder = new MediaRecorder(stream, {
          mimeType: type,
          ...(bitsPerSecond
            ? { videoBitsPerSecond: bitsPerSecond, audioBitsPerSecond: 128000 }
            : { audioBitsPerSecond: 48000 }),
          ...({ videoKeyFrameIntervalDuration: 2000 } as MediaRecorderOptions),
        });
        recorder.addEventListener("error", (event) =>
          report(`recorder onerror ${type}: ${(event as unknown as { error?: Error }).error?.message ?? "?"}`),
        );
        return start(recorder);
      } catch (recorderError) {
        problems.push(`${type} → ${(recorderError as Error).message}`);
      }
    }
    try {
      return start(new MediaRecorder(stream));
    } catch (recorderError) {
      problems.push(`default → ${(recorderError as Error).message}`);
    }
    report(`makeRec falló: ${problems.join(" | ")}`);
    throw new Error("Chrome no pudo arrancar el grabador");
  }
  function startRecording(): void {
    const current = session;
    if (!current) return;
    current.accumulated = 0;
    current.discarded = false;
    current.thumbnail = null;
    current.thumbnailBusy = false;
    current.compositor.resetClock();
    current.compositor.resume();
    const main = new MediaStream([current.compositor.track, ...(current.audioTrack ? [current.audioTrack] : [])]);
    const videoChunks: Blob[] = [];
    current.videoChunks = videoChunks;
    current.videoRecorder = makeRecorder(
      main,
      VIDEO_TYPES,
      current.mode === "cam" ? 4_000_000 : 5_000_000,
      videoChunks,
      () => void finish(),
    );
    current.audioRecorder = null;
    if (current.audioTrack) {
      const audioChunks: Blob[] = [];
      current.audioChunks = audioChunks;
      try {
        current.audioRecorder = makeRecorder(new MediaStream([current.audioTrack]), AUDIO_TYPES, 0, audioChunks); // light audio to transcribe
      } catch (audioError) {
        console.warn("recorder: no arrancó el grabador de audio para transcribir", audioError);
        current.audioRecorder = null;
      }
    }
    current.segmentStart = Date.now();
    current.compositor.onTick = () => {
      if (!session) return;
      const clock = formatDuration(elapsed());
      if (clock !== session.clock) {
        session.clock = clock;
        for (const bar of bars()) {
          const clockText = bar.querySelector(".t");
          if (clockText) clockText.textContent = clock;
        }
      }
      if (
        session.videoRecorder &&
        !session.thumbnail &&
        !session.thumbnailBusy &&
        elapsed() > THUMBNAIL_AFTER_SECONDS
      ) {
        session.thumbnailBusy = true;
        void session.compositor
          .snapshot()
          .then((thumbnail) => {
            if (session) session.thumbnail = thumbnail;
          })
          .catch((snapshotError: unknown) => console.warn("recorder: no salió la miniatura", snapshotError));
      }
    };
    current.clock = "";
    paintBars();
    paintRecordingMessage();
  }
  function togglePause(): void {
    const current = session;
    if (!current?.videoRecorder) return;
    const recorders = [current.videoRecorder, current.audioRecorder].filter((item): item is MediaRecorder => !!item);
    if (current.videoRecorder.state === "recording") {
      for (const recorder of recorders) recorder.pause();
      current.compositor.pause();
      current.accumulated += (Date.now() - current.segmentStart) / 1000;
    } else if (current.videoRecorder.state === "paused") {
      current.compositor.resume();
      for (const recorder of recorders) recorder.resume();
      current.segmentStart = Date.now();
    }
    paintBars();
  }
  function restart(): void {
    const current = session;
    if (!current?.videoRecorder) return;
    for (const recorder of [current.videoRecorder, current.audioRecorder]) {
      if (!recorder) continue;
      recorder.onstop = null;
      recorder.ondataavailable = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    startRecording();
    deps.toaster.show("Empezamos de nuevo");
  }
  function stop(): void {
    const current = session;
    if (!current?.videoRecorder || current.videoRecorder.state === "inactive") return;
    current.finalDuration = elapsed();
    const recorders = [current.videoRecorder, current.audioRecorder].filter((item): item is MediaRecorder => !!item);
    if (current.videoRecorder.state === "paused")
      for (const recorder of recorders) if (recorder.state === "paused") recorder.resume();
    for (const recorder of recorders) if (recorder.state !== "inactive") recorder.stop();
  }
  function discard(): void {
    if (!session) return;
    if (!session.videoRecorder) return cancel();
    session.discarded = true;
    stop();
  }
  const onBarAction = (action: BarAction) => {
    if (!session) return;
    if (action === "stop") stop();
    else if (action === "pause") togglePause();
    else if (action === "restart") restart();
    else if (action === "discard") discard();
    else if (action === "corner") setCorner(CORNERS[(CORNERS.indexOf(corner()) + 1) % CORNERS.length]!);
    else if (action === "camera") {
      setCameraSize(cameraSize() === "hidden" ? session.lastSize : "hidden");
      fitFloatingCamera();
    }
  };

  async function recordNow(): Promise<void> {
    const current = session;
    if (!current) return;
    try {
      if (current.screen && floatingWindowApi()) {
        try {
          await openFloatingWindow(); // needs this same click
        } catch (floatingError) {
          report(`pip: ${(floatingError as Error).message}`);
        }
      }
      const audioTracks = [...(current.screen?.getAudioTracks() ?? []), ...(current.mic?.getAudioTracks() ?? [])];
      if (audioTracks.length) {
        // voice + screen sound in one track
        current.audioContext = new AudioContext();
        const mixedAudio = current.audioContext.createMediaStreamDestination();
        for (const track of audioTracks)
          current.audioContext.createMediaStreamSource(new MediaStream([track])).connect(mixedAudio);
        current.audioTrack = mixedAudio.stream.getAudioTracks()[0] ?? null;
      }
      setPhase("recording"); // the layer's bar mounts itself (mountPageBar, from its ref)
      await runCountdown();
      if (!session) return;
      session.compositor.lock();
      startRecording();
      document.title = "● Grabando · Felia";
    } catch (recordError) {
      cancel();
      deps.toaster.error(`No se pudo empezar: ${(recordError as Error).message}`);
      report(`recNow: ${(recordError as Error).name} ${(recordError as Error).message}`);
    }
  }
  function runCountdown(): Promise<void> {
    return new Promise((resolve) => {
      let remaining = COUNTDOWN_FROM;
      setCountdown(remaining);
      showFloatingCountdown(remaining);
      const timer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0 || !session) {
          clearInterval(timer);
          setCountdown(0);
          showFloatingCountdown(0);
          resolve();
        } else {
          setCountdown(remaining);
          showFloatingCountdown(remaining);
        }
      }, 1000);
    });
  }
  function mountPageBar(): void {
    const current = session;
    if (!current || !barHost) return;
    barHost.innerHTML = barHtml(!!current.camera && current.mode !== "cam");
    const bar = barHost.querySelector<HTMLElement>(".rb");
    if (bar) wireBar(bar, onBarAction);
    const mirror = current.surface === "monitor" && current.mode !== "cam"; // full screen: no live view, it would record itself
    if (liveVideo) {
      liveVideo.srcObject = mirror ? null : new MediaStream([current.compositor.track]);
      liveVideo.style.transform = current.mode === "cam" && facing() === "user" ? "scaleX(-1)" : "";
    }
    paintBars();
    paintRecordingMessage();
  }
  function paintRecordingMessage(): void {
    const current = session;
    if (!current) return;
    if (current.mode === "cam") setRecordingMessage("camera");
    else if (current.floatingWindow) setRecordingMessage("floating");
    else if (floatingWindowApi()) setRecordingMessage("floatingClosed");
    else setRecordingMessage("comeBack");
  }

  // ---------- Chrome's floating window ----------
  async function openFloatingWindow(): Promise<void> {
    const current = session;
    const api = floatingWindowApi();
    if (!current || current.floatingWindow || !api) return;
    const liveView = current.surface !== "monitor",
      withCamera = !!current.camera,
      ratio = current.compositor.width ? current.compositor.height / current.compositor.width : 9 / 16;
    const bubble = !liveView && current.cameraInFloatingWindow;
    const barWidth = withCamera && !bubble ? 280 : bubble ? 262 : 240;
    const width = liveView ? Math.max(barWidth + 20, 340) : barWidth;
    const height = liveView ? Math.round(width * ratio) + 48 : bubble ? PIP_BUBBLE_HEIGHT : PIP_BAR_HEIGHT;
    // preferInitialWindowPlacement: so Chrome does not reuse the size of an old floating window
    const floating = await api.requestWindow({ width, height, preferInitialWindowPlacement: true });
    current.floatingWindow = floating;
    setFloatingOpen(true);
    const doc = floating.document;
    doc.head.innerHTML = `<meta charset="utf-8"><title>Grabando · Felia</title><style>${BAR_CSS}${PIP_CSS}</style>`;
    doc.body.className = liveView ? "mon" : "pill";
    doc.body.innerHTML = liveView
      ? `<div class="mv"><video autoplay muted playsinline></video>${withCamera ? CORNERS.map((item) => `<button class="hit" data-c="${item}" title="Mover la cámara acá"></button>`).join("") : ""}<div class="cd" hidden></div></div><div class="foot">${barHtml(withCamera)}</div>`
      : `<div class="cd" hidden></div>${barHtml(withCamera, !bubble)}${bubble ? `<div class="bub"><video autoplay muted playsinline></video></div>` : ""}`;
    fitFloatingWindow(floating, width, height);
    const liveVideoElement = doc.querySelector<HTMLVideoElement>(liveView ? "video" : ".bub video");
    if (liveVideoElement)
      liveVideoElement.srcObject = liveView
        ? new MediaStream([current.compositor.track])
        : new MediaStream(current.camera?.getVideoTracks() ?? []);
    let refitting = false;
    floating.addEventListener("resize", () => {
      // fixed size: if it is enlarged by accident, it goes back (when Chrome allows it)
      if (refitting) return;
      refitting = true;
      setTimeout(() => {
        refitting = false;
        fitFloatingCamera();
      }, 400);
    });
    const bar = doc.querySelector<HTMLElement>(".rb");
    if (bar) wireBar(bar, onBarAction);
    doc.querySelectorAll<HTMLElement>(".hit").forEach((hit) => {
      hit.addEventListener("click", () => setCorner(hit.dataset["c"] as CameraCorner));
    });
    floating.addEventListener("pagehide", () => {
      if (session && session.floatingWindow === floating) {
        session.floatingWindow = null;
        setFloatingOpen(false);
        paintRecordingMessage();
      }
    });
    paintBars();
    paintRecordingMessage();
  }
  /** With Chrome zoomed in Felia (125 %), the floating window is too: undone so the bar stays small. */
  function fitFloatingWindow(floating: Window, width: number, height: number): void {
    try {
      const zoom = floating.outerWidth && floating.innerWidth ? floating.outerWidth / floating.innerWidth : 1;
      const zoomed = zoom > 1.04 || zoom < 0.96;
      if (zoomed) floating.document.documentElement.style.setProperty("zoom", String(1 / zoom));
      const innerWidth = floating.innerWidth * (zoomed ? zoom : 1),
        innerHeight = floating.innerHeight * (zoomed ? zoom : 1);
      if (Math.abs(innerWidth - width) > 6 || Math.abs(innerHeight - height) > 6)
        floating.resizeTo(
          Math.round(floating.outerWidth - innerWidth + width),
          Math.round(floating.outerHeight - innerHeight + height),
        );
    } catch (fitError) {
      report(`pipFit: ${(fitError as Error).message}`);
    }
  }
  /** The floating window measures exactly what it shows: the bar alone, or circle and bar. */
  function fitFloatingCamera(): void {
    const floating = session?.floatingWindow;
    if (!floating || !session) return;
    const resize = (width: number, height: number) => {
      try {
        if (Math.abs(floating.innerWidth - width) > 4 || Math.abs(floating.innerHeight - height) > 4)
          floating.resizeTo(
            floating.outerWidth - floating.innerWidth + width,
            floating.outerHeight - floating.innerHeight + height,
          );
      } catch (resizeError) {
        console.warn("recorder:fitFloatingCamera Chrome no dejó cambiar el tamaño", resizeError);
      }
    };
    if (session.cameraInFloatingWindow) resize(262, cameraSize() === "hidden" ? PIP_BAR_HEIGHT : PIP_BUBBLE_HEIGHT);
    else if (session.surface === "monitor") resize(240 + (session.camera ? 22 : 0), PIP_BAR_HEIGHT);
  }
  function showFloatingCountdown(remaining: number): void {
    const counter = session?.floatingWindow?.document.querySelector<HTMLElement>(".cd");
    if (!counter) return;
    counter.hidden = !remaining;
    counter.textContent = remaining ? String(remaining) : "";
  }

  // ---------- when finished: put the MP4 in order, upload and open the link ----------
  async function finish(): Promise<void> {
    const current = session;
    if (!current?.videoRecorder) return;
    const duration = current.finalDuration ?? elapsed();
    await stopped(current.audioRecorder);
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!current.thumbnail && !current.discarded)
      current.thumbnail = await current.compositor.snapshot().catch(() => null);
    const { width, height } = current.compositor;
    cleanup();
    session = null;
    if (current.discarded) return deps.toaster.show("Grabación descartada");
    const type = (current.videoRecorder.mimeType || "video/webm").split(";")[0] ?? "video/webm";
    let video = new Blob(current.videoChunks, { type });
    if (!video.size) {
      deps.toaster.error(
        "La grabación salió vacía (Chrome no generó video). Probá de nuevo; si se repite, avisale a Claude.",
      );
      return report(`blob vacío ${type}`);
    }
    uploading = true;
    setUpload({ label: "Preparando", heading: "Un momento…", percent: 0, text: "Terminando el video…", failed: false });
    video = await finishMp4(video);
    const audioType = (current.audioRecorder?.mimeType || "audio/webm").split(";")[0] ?? "audio/webm";
    await runUpload(
      createUploadJob({
        title: current.title,
        folder: current.folder,
        duration,
        width,
        height,
        withCamera: !!current.camera,
        video,
        audio: current.audioChunks.length ? new Blob(current.audioChunks, { type: audioType }) : null,
        thumbnail: current.thumbnail,
      }),
    );
  }
  /** Chrome's MP4 comes in pieces with no index: `/mp4fix.js` puts it in order (duration, seeking, iPhone). */
  async function finishMp4(video: Blob): Promise<Blob> {
    if (!/mp4/.test(video.type)) return video;
    try {
      await loadClassicScript("/mp4fix.js");
      const fix = (window as { fmp4ToMp4?: (blob: Blob) => Promise<{ blob: Blob; duration: number } | null> })
        .fmp4ToMp4;
      if (!fix) return video;
      const finished = await fix(video);
      if (finished && finished.blob.size > 1000 && (await playsToTheEnd(finished.blob, finished.duration)))
        return finished.blob;
      if (finished) report("mp4fix: no pasó la prueba");
    } catch (fixError) {
      report(`mp4fix: ${(fixError as Error).message}`);
    }
    return video;
  }
  async function runUpload(job: UploadJob): Promise<void> {
    uploading = true;
    failedJob = null;
    setUpload({ label: "Subiendo", heading: "Un momento…", percent: 0, text: "Empezando…", failed: false });
    try {
      const vid = await uploadRecording(deps.api, job, {
        local: !!(window as { FELIA_LOCAL?: unknown }).FELIA_LOCAL,
        onProgress: (percent, text) =>
          setUpload({ label: "Subiendo", heading: "Un momento…", percent, text, failed: false }),
      });
      uploading = false;
      await copyText(videoLink(vid));
      deps.openAddress(`/v/${vid}?nuevo=1`);
    } catch (uploadError) {
      report(`subida: ${(uploadError as Error).message}`);
      failedJob = job;
      setUpload({
        label: "Subiendo",
        heading: "No se pudo subir",
        percent: 0,
        text: `${messageForPerson(uploadError)} Tu video sigue acá: reintentá o guardalo en tu compu.`,
        failed: true,
      });
    }
  }
  function saveToComputer(): void {
    if (!failedJob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(failedJob.video);
    link.download = `${failedJob.title.replace(/[\\/:*?"<>|]+/g, "-")}.${/mp4/.test(failedJob.video.type) ? "mp4" : "webm"}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  async function closeUpload(): Promise<void> {
    const confirmed = await deps.dialogs.confirm({
      title: "¿Cerrar sin subir?",
      text: "Si cerrás, esta grabación se pierde. Guardala en tu compu antes.",
      ok: "Cerrar igual",
      danger: true,
    });
    if (!confirmed) return;
    uploading = false;
    failedJob = null;
    setUpload(null);
  }

  /** While recording, a link opens in another tab so the recording is not cut. */
  const keepRecording = (event: MouseEvent) => {
    if (!session?.videoRecorder || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey)
      return;
    const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || link.target === "_blank" || link.getAttribute("href")?.startsWith("#")) return;
    event.preventDefault();
    event.stopPropagation();
    window.open(link.href, "_blank");
  };
  /** Leaving the page while recording or uploading asks first. */
  const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
    if (session?.videoRecorder || uploading) {
      event.preventDefault();
      event.returnValue = "";
    }
  };

  function RecorderHost(): JSX.Element {
    onSettled(() => {
      document.addEventListener("click", keepRecording, true);
      addEventListener("beforeunload", warnBeforeLeaving);
      return () => {
        document.removeEventListener("click", keepRecording, true);
        removeEventListener("beforeunload", warnBeforeLeaving);
        cancel();
      };
    });
    const go = () => {
      setPhase("idle");
      void chooseSource(title().trim(), destination() || null, withMic(), withSystemAudio());
    };
    const bubbleVisible = () => !!session?.camera && session.mode !== "cam" && !session.cameraInFloatingWindow;
    const readyNote = () => {
      if (!session) return "";
      if (session.mode === "cam") return "Mirá a la cámara y tocá Grabar.";
      if (!session.screen) return "";
      if (session.surface !== "monitor")
        return "Una ventanita flotante te deja pausar y terminar. No sale en el video.";
      return session.cameraInFloatingWindow
        ? "Tu cámara va en un círculo pegado a la barrita. Salen los dos en el video: movelos juntos a un costado."
        : "La barrita para pausar y terminar sale en el video: llevala a un costado.";
    };
    const recordingTitle = () =>
      !session || session.mode === "cam"
        ? "Grabando"
        : session.surface === "monitor"
          ? "Grabando tu pantalla"
          : session.surface === "window"
            ? "Grabando la ventana"
            : "Grabando la pestaña";
    return (
      <>
        <Show when={phase() === "setup"}>
          <div class="modal">
            <form
              class={`sheet ${styles.sheet}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="recorder-setup-title"
              onSubmit={(event) => {
                event.preventDefault();
                go();
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setPhase("idle");
              }}
            >
              <p class="label">Nuevo video</p>
              <h2 id="recorder-setup-title" class={`font-serif ${styles.title}`}>
                ¿Qué grabamos?
              </h2>
              <input
                class={styles.field}
                placeholder="Título (lo podés cambiar después)"
                aria-label="Título"
                autocomplete="off"
                data-lpignore="true"
                data-1p-ignore=""
                value={title()}
                onInput={(event) => setTitle(event.currentTarget.value)}
                ref={(element) => setTimeout(() => element.focus(), 30)}
              />
              <Show when={canRecordScreen()}>
                <div class={styles.modes} role="radiogroup" aria-label="Qué grabar">
                  <For
                    each={
                      [
                        { value: "both", label: "Pantalla y cámara" },
                        { value: "screen", label: "Solo pantalla" },
                        { value: "cam", label: "Solo cámara" },
                      ] as const
                    }
                  >
                    {(option) => (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode() === option.value ? "true" : "false"}
                        onClick={() => {
                          setMode(option.value);
                          saveSettings();
                        }}
                      >
                        {option.label}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <div class={styles.options}>
                <label class={styles.option}>
                  <span>Micrófono</span>
                  <span class="sw">
                    <input
                      type="checkbox"
                      checked={withMic()}
                      onChange={(event) => setWithMic(event.currentTarget.checked)}
                    />
                    <span />
                  </span>
                </label>
                <Show when={mode() !== "cam"}>
                  <label class={styles.option}>
                    <span>Audio de la pantalla</span>
                    <span class="sw">
                      <input
                        type="checkbox"
                        checked={withSystemAudio()}
                        onChange={(event) => setWithSystemAudio(event.currentTarget.checked)}
                      />
                      <span />
                    </span>
                  </label>
                </Show>
                <label class={styles.option}>
                  <span>Se guarda en</span>
                  <select
                    class={styles.destination}
                    aria-label="Se guarda en"
                    onChange={(event) => setDestination(event.currentTarget.value)}
                  >
                    <option value="" selected={!destination()}>
                      Biblioteca (sin carpeta)
                    </option>
                    <For each={deps.folders()}>
                      {(folder) => (
                        <option value={folder.id} selected={destination() === folder.id}>
                          {folder.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
              </div>
              <Show when={mode() !== "cam"}>
                <p class={styles.hint}>
                  En el paso siguiente Chrome te deja elegir una <b>pestaña</b>, una <b>ventana</b> o la{" "}
                  <b>pantalla completa</b>.
                </p>
              </Show>
              <div class={styles.actions}>
                <button type="button" class="btn-line" onClick={() => setPhase("idle")}>
                  Cancelar
                </button>
                <button type="submit" class="btn-rec">
                  {mode() === "cam" ? "Siguiente" : "Elegir qué grabar"}
                </button>
              </div>
            </form>
          </div>
        </Show>

        <Show when={phase() === "ready"}>
          <div class="modal">
            <div
              class={`sheet ${styles.sheet} ${styles.wide}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="recorder-ready-title"
            >
              <div class={styles.readyHead}>
                <div>
                  <p class="label">Paso 2 de 2</p>
                  <h2 id="recorder-ready-title" class={`font-serif ${styles.title}`}>
                    Así va a quedar
                  </h2>
                </div>
                <p class={styles.sourceInfo}>
                  {previewShape()
                    ? `${session?.mode === "cam" ? "Cámara" : (SURFACE_NAMES[session?.surface ?? "monitor"] ?? "Pantalla")} · ${previewShape()!.width}×${previewShape()!.height}`
                    : ""}
                </p>
              </div>
              <div
                class={styles.preview}
                style={
                  previewShape()
                    ? {
                        "aspect-ratio": `${previewShape()!.width} / ${previewShape()!.height}`,
                        "max-width": `${Math.round((innerHeight * 0.52 * previewShape()!.width) / previewShape()!.height)}px`,
                      }
                    : {}
                }
              >
                <video
                  ref={(element) => {
                    previewVideo = element;
                    connectPreview();
                  }}
                  autoplay
                  muted
                  playsinline
                  style={{ transform: session?.mode === "cam" && facing() === "user" ? "scaleX(-1)" : "" }}
                />
                <Show when={!previewShape()}>
                  <div class={styles.previewWait}>Conectando…</div>
                </Show>
                <Show when={bubbleVisible()}>
                  <For each={CORNERS}>
                    {(item) => (
                      <button
                        type="button"
                        class={styles.cornerHit}
                        data-corner={item}
                        aria-label="Mover la cámara a esta esquina"
                        onClick={() => setCorner(item)}
                      />
                    )}
                  </For>
                  <span class={styles.previewHint}>Tocá una esquina para mover la cámara</span>
                </Show>
              </div>
              <Show when={bubbleVisible() || (session?.mode === "cam" && !canRecordScreen())}>
                <div class={styles.cameraRow}>
                  <Show when={bubbleVisible()}>
                    <span class={styles.cameraLabel}>Cámara</span>
                    <div class={styles.sizes} role="radiogroup" aria-label="Tamaño de la cámara">
                      <For
                        each={
                          [
                            { value: "normal", label: "Normal" },
                            { value: "small", label: "Pequeña" },
                            { value: "hidden", label: "Oculta" },
                          ] as const
                        }
                      >
                        {(option) => (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={cameraSize() === option.value ? "true" : "false"}
                            onClick={() => setCameraSize(option.value)}
                          >
                            {option.label}
                          </button>
                        )}
                      </For>
                    </div>
                  </Show>
                  <Show when={session?.mode === "cam" && !canRecordScreen()}>
                    <button type="button" class={`btn-line ${styles.smallButton}`} onClick={() => void flipCamera()}>
                      Cambiar cámara
                    </button>
                  </Show>
                </div>
              </Show>
              <p class={styles.hint}>{readyNote()}</p>
              <div class={styles.actions}>
                <button type="button" class="btn-line" onClick={cancel}>
                  Cancelar
                </button>
                <button type="button" class="btn-rec" onClick={() => void recordNow()}>
                  <span class={styles.recDot} aria-hidden="true" />
                  Grabar
                </button>
              </div>
            </div>
          </div>
        </Show>

        <Show when={phase() === "recording"}>
          {/* with the floating window open, Felia looks and works as usual: the page's layer hides */}
          <div
            class={styles.recording}
            hidden={session?.mode !== "cam" && floatingOpen()}
            data-full-screen={session?.surface === "monitor" && session.mode !== "cam" ? "" : undefined}
          >
            <h2 class={styles.recordingTitle}>{recordingTitle()}</h2>
            <video
              ref={(element) => {
                liveVideo = element;
              }}
              class={styles.liveVideo}
              autoplay
              muted
              playsinline
            />
            <div
              ref={(element) => {
                barHost = element;
                mountPageBar();
              }}
            />
            <p class={styles.recordingMessage}>
              <Switch>
                <Match when={recordingMessage() === "camera"}>Tocá el botón rojo para terminar.</Match>
                <Match when={recordingMessage() === "floatingClosed"}>
                  Cerraste la barrita flotante.{" "}
                  <button
                    type="button"
                    class={styles.linkButton}
                    onClick={() =>
                      void openFloatingWindow().catch((floatingError: unknown) =>
                        deps.toaster.show(`No se pudo abrir: ${(floatingError as Error).message}`),
                      )
                    }
                  >
                    Abrirla de nuevo
                  </button>
                </Match>
                <Match when={recordingMessage() === "comeBack"}>Volvé a esta pestaña para pausar o terminar.</Match>
              </Switch>
            </p>
          </div>
        </Show>

        <Show when={countdown() > 0}>
          <div class="count" aria-live="assertive">
            {countdown()}
          </div>
        </Show>

        <Show when={upload()}>
          {(view) => (
            <div class="modal">
              <div
                class={`sheet ${styles.sheet} ${styles.uploadSheet}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="recorder-upload-title"
              >
                <p class="label">{view().label}</p>
                <h2 id="recorder-upload-title" class={`font-serif ${styles.title}`}>
                  {view().heading}
                </h2>
                <div class={styles.progressTrack}>
                  <div class={styles.progressBar} style={{ width: `${view().percent}%` }} />
                </div>
                <p class={styles.progressText}>{view().text}</p>
                <Show when={view().failed}>
                  <div class={styles.uploadActions}>
                    <button type="button" class="btn-ink" onClick={() => failedJob && void runUpload(failedJob)}>
                      Reintentar
                    </button>
                    <button type="button" class="btn-line" onClick={saveToComputer}>
                      Guardar el video en mi compu
                    </button>
                    <button type="button" class="btn" onClick={() => void closeUpload()}>
                      Cerrar
                    </button>
                  </div>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </>
    );
  }

  return {
    /** Whether a recording is going on (links then open in another tab). */
    isRecording: () => phase() === "recording",
    /**
     * Opens step 1, saving in `folderId` by default.
     *
     * @param folderId the open folder, or null.
     */
    openSetup(folderId: string | null): void {
      if (session) return deps.toaster.show("Ya hay una grabación en curso");
      setTitle("");
      setDestination(folderId ?? "");
      setPhase("setup");
    },
    RecorderHost,
  };
}
