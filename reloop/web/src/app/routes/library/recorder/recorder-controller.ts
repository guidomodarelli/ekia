/**
 * The recorder of «Nuevo video», without React: the streams, the mix, the two recorders, Chrome's floating window
 * (another document, plain DOM), the countdown, the bar's buttons and the upload. It keeps what the screen shows in an
 * immutable {@link RecorderState} and tells its listeners each time it changes (`recorder.tsx` reads it with
 * `useSyncExternalStore`). The live parts (streams, recorders, timers) live in one mutable {@link Session}, which the
 * screen never reads.
 *
 * Ported from the old page's `rec.js` with the same behavior; the mix lives in `compositor.ts`, the bar in
 * `recording-bar.ts` and the upload in `upload.ts`.
 */
import type { ApiClient } from "../../../api/api-client.ts";
import { messageForPerson } from "../../../components/api-error-notice.tsx";
import { copyText, videoLink } from "../../../lib/share.ts";
import { loadClassicScript } from "../../../lib/load-classic-script.ts";
import { notify } from "../../../../ui/toaster.tsx";
import type { ConfirmOptions } from "../../../../ui/confirm-dialog.tsx";
import { formatDuration } from "../library-format.ts";
import { Compositor, type CameraCorner, type CameraSize } from "./compositor.ts";
import { BAR_CSS, PIP_CSS, barHtml, paintBar, wireBar, type BarAction } from "./recording-bar.ts";
import { createUploadJob, uploadRecording, type UploadJob } from "../../../lib/video-upload.ts";

/** What is recorded: screen and camera, only the screen, only the camera. */
export type RecordMode = "both" | "screen" | "cam";
/** What Chrome shared: the whole screen, a window or a tab. */
export type Surface = "monitor" | "window" | "browser";
type Phase = "idle" | "setup" | "ready" | "recording";
/** The line under the recording's title: what to do to finish. */
export type RecordingMessage = "camera" | "floating" | "floatingClosed" | "comeBack";

export const CORNERS: readonly CameraCorner[] = ["bl", "br", "tr", "tl"];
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
const RECORDING_TITLE = "● Grabando · Reloop";
const IDLE_TITLE = "Videos | Reloop";

/** Whether this device can record its screen (computers; not phones). */
export const canRecordScreen = (): boolean =>
  !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** What the screen shows of the recording going on (copied out of the live {@link Session}). */
export interface SessionView {
  mode: RecordMode;
  surface: Surface;
  hasScreen: boolean;
  hasCamera: boolean;
  /** Full screen with camera: the camera goes in the circle under the floating bar (it is recorded with the screen). */
  cameraInFloatingWindow: boolean;
}

/** What the upload dialog shows. */
export interface UploadView {
  label: string;
  heading: string;
  percent: number;
  text: string;
  failed: boolean;
}

/** Everything the recorder's screen shows. */
export interface RecorderState {
  phase: Phase;
  mode: RecordMode;
  cameraSize: CameraSize;
  corner: CameraCorner;
  facing: "user" | "environment";
  /** The folder «Se guarda en» starts with (the open one). */
  setupFolder: string;
  countdown: number;
  previewShape: { width: number; height: number } | null;
  upload: UploadView | null;
  recordingMessage: RecordingMessage;
  floatingOpen: boolean;
  session: SessionView | null;
}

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
    console.warn(`recorder:readSettings no pudo leer ${SETTINGS_KEY}`, readError);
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

/** The message of anything thrown (a DOMException, an Error or something else). */
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const errorName = (error: unknown): string => (error instanceof Error ? error.name : "");

/**
 * The page's own styles as text (Tailwind with ReUI's tokens, `ui/theme.css`), for Chrome's floating window: it is
 * another document, and the bar's colors are those tokens. A sheet that cannot be read (another origin) is left out
 * and reported.
 *
 * @param onUnreadable what to do with a sheet that could not be read.
 * @returns the CSS.
 */
function pageStylesText(onUnreadable: (message: string) => void): string {
  return [...document.styleSheets]
    .map((sheet) => {
      try {
        return [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
      } catch (readError) {
        onUnreadable(`pipStyles: no se pudo leer ${sheet.href ?? "una hoja inline"}: ${errorText(readError)}`);
        return "";
      }
    })
    .join("\n");
}

/**
 * Checks that the finished MP4 opens and can be seeked to the end.
 *
 * @param file the finished file.
 * @param duration the duration it should have, in seconds.
 * @returns whether it plays to the end.
 */
function playsToTheEnd(file: Blob, duration: number): Promise<boolean> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const address = URL.createObjectURL(file);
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

/** What the recorder needs from the page, which can change between renders. */
export interface RecorderPageHooks {
  /** Opens the uploaded video's page (with the router). */
  openAddress: (address: string) => void;
  /** Asks before something that cannot be undone (closing a failed upload). */
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

/** The recorder: its state for the screen and what the screen calls. */
export type RecorderController = ReturnType<typeof createRecorderController>;

/**
 * Creates the recorder.
 *
 * @param api the client (the upload and `/api/log`).
 * @returns the controller.
 */
export function createRecorderController(api: ApiClient) {
  const settings = readSettings();
  let state: RecorderState = {
    phase: "idle",
    mode: settings.mode,
    cameraSize: settings.size,
    corner: settings.corner,
    facing: "user",
    setupFolder: "",
    countdown: 0,
    previewShape: null,
    upload: null,
    recordingMessage: "comeBack",
    floatingOpen: false,
    session: null,
  };
  const listeners = new Set<() => void>();
  let hooks: RecorderPageHooks | null = null;
  let session: Session | null = null;
  let uploading = false;
  let failedJob: UploadJob | null = null;
  let previewVideo: HTMLVideoElement | null = null;
  let liveVideo: HTMLVideoElement | null = null;
  let barHost: HTMLDivElement | null = null;

  const update = (change: Partial<RecorderState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };
  const viewOf = (current: Session): SessionView => ({
    mode: current.mode,
    surface: current.surface,
    hasScreen: !!current.screen,
    hasCamera: !!current.camera,
    cameraInFloatingWindow: current.cameraInFloatingWindow,
  });

  const saveSettings = () => {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          size: state.cameraSize === "hidden" ? "normal" : state.cameraSize,
          corner: state.corner,
          mode: state.mode,
        }),
      );
    } catch (writeError) {
      console.warn(`recorder:saveSettings no pudo guardar ${SETTINGS_KEY}`, writeError);
    }
  };
  /** Tells Reloop's log what went wrong with a recording (as the old page did), and the console. */
  const report = (message: string) => {
    console.warn(`recorder: ${message}`);
    const entry = { msg: message, ua: navigator.userAgent, w: screen.width, h: screen.height };
    // the log keeps the body as text (up to 4000 characters): it goes as JSON, without a schema
    void api
      .call(
        api.rpc.api.log.$post(undefined, {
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
    const barState = {
      paused: session?.videoRecorder?.state === "paused",
      cameraSize: state.cameraSize,
      corner: state.corner,
      clock: session?.clock ?? "",
    };
    for (const bar of bars()) paintBar(bar, barState);
    session?.floatingWindow?.document
      .querySelectorAll<HTMLElement>(".hit")
      .forEach((hit) => hit.classList.toggle("on", hit.dataset["c"] === state.corner));
  };
  const setCameraSize = (size: CameraSize) => {
    if (size !== "hidden" && session) session.lastSize = size;
    update({ cameraSize: size });
    saveSettings();
    paintBars();
  };
  const setCorner = (corner: CameraCorner) => {
    update({ corner });
    saveSettings();
    paintBars();
  };
  const layout = () => ({ size: state.cameraSize, corner: state.corner });
  const getCamera = () =>
    navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: state.facing },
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
    if (previewVideo) previewVideo.srcObject = null;
    if (liveVideo) liveVideo.srcObject = null;
    update({ phase: "idle", countdown: 0, floatingOpen: false, session: null });
    document.title = IDLE_TITLE;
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
    const streams: MediaStream[] = [];
    const { mode } = state;
    try {
      let screenStream: MediaStream | null = null;
      let surface: Surface = "monitor";
      if (mode !== "cam") {
        const CaptureControllerType = (
          window as { CaptureController?: new () => { setFocusBehavior(behavior: string): void } }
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
          if (errorName(displayError) === "NotAllowedError") throw displayError;
          report(`gDM con límites falló: ${errorText(displayError)}`);
          screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: recordSystemAudio });
        }
        try {
          controller?.setFocusBehavior("no-focus-change"); // so it does not take you out of Reloop
        } catch (focusError) {
          console.warn("recorder: setFocusBehavior no está en este navegador", focusError);
        }
        streams.push(screenStream);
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
      if (mode !== "screen") {
        cameraStream = await getCamera().catch((cameraError: unknown) => {
          report(`cámara: ${errorName(cameraError)} ${errorText(cameraError)}`);
          return null;
        });
        if (cameraStream) streams.push(cameraStream);
        else if (mode === "cam") throw new Error("no se pudo abrir la cámara");
        else notify.info("No se pudo abrir la cámara: sigue solo la pantalla");
      }
      let micStream: MediaStream | null = null;
      if (recordMic) {
        micStream = await navigator.mediaDevices
          .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
          .catch((micError: unknown) => {
            report(`micrófono: ${errorText(micError)}`);
            notify.info("No se pudo abrir el micrófono: el video va sin tu voz");
            return null;
          });
        if (micStream) streams.push(micStream);
      }
      const cameraInFloatingWindow = surface === "monitor" && !!cameraStream && mode !== "cam";
      session = {
        mode,
        title: videoTitle,
        folder,
        streams,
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
        lastSize: state.cameraSize === "hidden" ? "normal" : state.cameraSize,
        clock: "",
      };
      window.focus();
      showReady();
    } catch (startError) {
      for (const stream of streams) for (const track of stream.getTracks()) track.stop();
      cancel();
      if (errorName(startError) !== "NotAllowedError") {
        notify.error(`No se pudo empezar: ${errorText(startError)}`);
        report(`go: ${errorName(startError)} ${errorText(startError)}`);
      }
    }
  }

  // ---------- step 2: this is how it will look ----------
  function showReady(): void {
    if (!session) return;
    const { compositor } = session;
    compositor.onSize = (width, height) => update({ previewShape: { width, height } });
    update({
      phase: "ready",
      session: viewOf(session),
      previewShape: compositor.width ? { width: compositor.width, height: compositor.height } : null,
    });
    connectPreview(); // after «Cambiar cámara» the preview is already there; the first time its ref connects it
  }
  function connectPreview(): void {
    if (previewVideo && session) previewVideo.srcObject = new MediaStream([session.compositor.track]);
  }
  const otherSide = (facing: RecorderState["facing"]) => (facing === "user" ? "environment" : "user");
  async function flipCamera(): Promise<void> {
    if (!session) return;
    update({ facing: otherSide(state.facing) });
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
      update({ facing: otherSide(state.facing) });
      console.warn("recorder:flipCamera", flipError);
      notify.info("No se pudo cambiar de cámara");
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
        problems.push(`${type} → ${errorText(recorderError)}`);
      }
    }
    try {
      return start(new MediaRecorder(stream));
    } catch (recorderError) {
      problems.push(`default → ${errorText(recorderError)}`);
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
        // light audio to transcribe
        current.audioRecorder = makeRecorder(new MediaStream([current.audioTrack]), AUDIO_TYPES, 0, audioChunks);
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
    notify.info("Empezamos de nuevo");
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
    else if (action === "corner") setCorner(CORNERS[(CORNERS.indexOf(state.corner) + 1) % CORNERS.length]!);
    else if (action === "camera") {
      setCameraSize(state.cameraSize === "hidden" ? session.lastSize : "hidden");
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
          report(`pip: ${errorText(floatingError)}`);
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
      update({ phase: "recording" }); // the layer's bar mounts itself (attachBarHost, from its ref)
      await runCountdown();
      if (!session) return;
      session.compositor.lock();
      startRecording();
      document.title = RECORDING_TITLE;
    } catch (recordError) {
      cancel();
      notify.error(`No se pudo empezar: ${errorText(recordError)}`);
      report(`recNow: ${errorName(recordError)} ${errorText(recordError)}`);
    }
  }
  function runCountdown(): Promise<void> {
    return new Promise((resolve) => {
      let remaining = COUNTDOWN_FROM;
      update({ countdown: remaining });
      showFloatingCountdown(remaining);
      const timer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0 || !session) {
          clearInterval(timer);
          update({ countdown: 0 });
          showFloatingCountdown(0);
          resolve();
        } else {
          update({ countdown: remaining });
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
      liveVideo.style.transform = current.mode === "cam" && state.facing === "user" ? "scaleX(-1)" : "";
    }
    paintBars();
    paintRecordingMessage();
  }
  function paintRecordingMessage(): void {
    const current = session;
    if (!current) return;
    if (current.mode === "cam") update({ recordingMessage: "camera" });
    else if (current.floatingWindow) update({ recordingMessage: "floating" });
    else if (floatingWindowApi()) update({ recordingMessage: "floatingClosed" });
    else update({ recordingMessage: "comeBack" });
  }

  // ---------- Chrome's floating window ----------
  async function openFloatingWindow(): Promise<void> {
    const current = session;
    const pictureInPicture = floatingWindowApi();
    if (!current || current.floatingWindow || !pictureInPicture) return;
    const liveView = current.surface !== "monitor";
    const withCamera = !!current.camera;
    const ratio = current.compositor.width ? current.compositor.height / current.compositor.width : 9 / 16;
    const bubble = !liveView && current.cameraInFloatingWindow;
    const barWidth = withCamera && !bubble ? 280 : bubble ? 262 : 240;
    const width = liveView ? Math.max(barWidth + 20, 340) : barWidth;
    const height = liveView ? Math.round(width * ratio) + 48 : bubble ? PIP_BUBBLE_HEIGHT : PIP_BAR_HEIGHT;
    // preferInitialWindowPlacement: so Chrome does not reuse the size of an old floating window
    const floating = await pictureInPicture.requestWindow({ width, height, preferInitialWindowPlacement: true });
    current.floatingWindow = floating;
    update({ floatingOpen: true });
    const floatingDocument = floating.document;
    floatingDocument.head.innerHTML = `<meta charset="utf-8"><title>Grabando · Reloop</title>`;
    const floatingStyles = floatingDocument.createElement("style");
    floatingStyles.textContent = `${pageStylesText(report)}\n${BAR_CSS}${PIP_CSS}`;
    floatingDocument.head.append(floatingStyles);
    floatingDocument.documentElement.classList.add("dark"); // ReUI's dark tokens, like the recording layer in the page
    floatingDocument.body.className = liveView ? "mon" : "pill";
    floatingDocument.body.innerHTML = liveView
      ? `<div class="mv"><video autoplay muted playsinline></video>${withCamera ? CORNERS.map((item) => `<button class="hit" data-c="${item}" title="Mover la cámara acá"></button>`).join("") : ""}<div class="cd" hidden></div></div><div class="foot">${barHtml(withCamera)}</div>`
      : `<div class="cd" hidden></div>${barHtml(withCamera, !bubble)}${bubble ? `<div class="bub"><video autoplay muted playsinline></video></div>` : ""}`;
    fitFloatingWindow(floating, width, height);
    const liveVideoElement = floatingDocument.querySelector<HTMLVideoElement>(liveView ? "video" : ".bub video");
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
    const bar = floatingDocument.querySelector<HTMLElement>(".rb");
    if (bar) wireBar(bar, onBarAction);
    floatingDocument.querySelectorAll<HTMLElement>(".hit").forEach((hit) => {
      hit.addEventListener("click", () => setCorner(hit.dataset["c"] as CameraCorner));
    });
    floating.addEventListener("pagehide", () => {
      if (session && session.floatingWindow === floating) {
        session.floatingWindow = null;
        update({ floatingOpen: false });
        paintRecordingMessage();
      }
    });
    paintBars();
    paintRecordingMessage();
  }
  /** With Chrome zoomed in Reloop (125 %), the floating window is too: undone so the bar stays small. */
  function fitFloatingWindow(floating: Window, width: number, height: number): void {
    try {
      const zoom = floating.outerWidth && floating.innerWidth ? floating.outerWidth / floating.innerWidth : 1;
      const zoomed = zoom > 1.04 || zoom < 0.96;
      if (zoomed) floating.document.documentElement.style.setProperty("zoom", String(1 / zoom));
      const innerWidth = floating.innerWidth * (zoomed ? zoom : 1);
      const innerHeight = floating.innerHeight * (zoomed ? zoom : 1);
      if (Math.abs(innerWidth - width) > 6 || Math.abs(innerHeight - height) > 6)
        floating.resizeTo(
          Math.round(floating.outerWidth - innerWidth + width),
          Math.round(floating.outerHeight - innerHeight + height),
        );
    } catch (fitError) {
      report(`pipFit: ${errorText(fitError)}`);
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
    if (session.cameraInFloatingWindow) resize(262, state.cameraSize === "hidden" ? PIP_BAR_HEIGHT : PIP_BUBBLE_HEIGHT);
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
    if (current.discarded) return notify.info("Grabación descartada");
    const type = (current.videoRecorder.mimeType || "video/webm").split(";")[0] ?? "video/webm";
    let video = new Blob(current.videoChunks, { type });
    if (!video.size) {
      notify.error(
        "La grabación salió vacía (Chrome no generó video). Probá de nuevo; si se repite, avisale a Claude.",
      );
      return report(`blob vacío ${type}`);
    }
    uploading = true;
    update({
      upload: { label: "Preparando", heading: "Un momento…", percent: 0, text: "Terminando el video…", failed: false },
    });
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
      report(`mp4fix: ${errorText(fixError)}`);
    }
    return video;
  }
  async function runUpload(job: UploadJob): Promise<void> {
    uploading = true;
    failedJob = null;
    update({ upload: { label: "Subiendo", heading: "Un momento…", percent: 0, text: "Empezando…", failed: false } });
    try {
      const vid = await uploadRecording(api, job, {
        local: !!(window as { RELOOP_LOCAL?: unknown }).RELOOP_LOCAL,
        onProgress: (percent, text) =>
          update({ upload: { label: "Subiendo", heading: "Un momento…", percent, text, failed: false } }),
      });
      uploading = false;
      await copyText(videoLink(vid));
      update({ upload: null });
      hooks?.openAddress(`/v/${vid}?nuevo=1`);
    } catch (uploadError) {
      report(`subida: ${errorText(uploadError)}`);
      failedJob = job;
      update({
        upload: {
          label: "Subiendo",
          heading: "No se pudo subir",
          percent: 0,
          text: `${messageForPerson(uploadError)} Tu video sigue acá: reintentá o guardalo en tu compu.`,
          failed: true,
        },
      });
    }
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

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: (): RecorderState => state,
    /** Gives the recorder the page's current ways to navigate and to ask. */
    connect(pageHooks: RecorderPageHooks): void {
      hooks = pageHooks;
    },
    /**
     * Starts listening to the page (links while recording, leaving while recording or uploading).
     *
     * @returns what stops it and throws away a recording that did not finish.
     */
    start(): () => void {
      document.addEventListener("click", keepRecording, true);
      addEventListener("beforeunload", warnBeforeLeaving);
      return () => {
        document.removeEventListener("click", keepRecording, true);
        removeEventListener("beforeunload", warnBeforeLeaving);
        cancel();
      };
    },
    /** Whether a recording is going on (links then open in another tab). */
    isRecording: (): boolean => state.phase === "recording",
    /**
     * Opens step 1, saving in `folderId` by default.
     *
     * @param folderId the open folder, or null.
     */
    openSetup(folderId: string | null): void {
      if (session) return notify.info("Ya hay una grabación en curso");
      update({ phase: "setup", setupFolder: folderId ?? "" });
    },
    closeSetup(): void {
      update({ phase: "idle" });
    },
    setMode(mode: RecordMode): void {
      update({ mode });
      saveSettings();
    },
    /** Step 1's «Elegir qué grabar»: asks the browser for the screen, the camera and the microphone. */
    chooseSource(videoTitle: string, folder: string | null, recordMic: boolean, recordSystemAudio: boolean): void {
      update({ phase: "idle" });
      void chooseSource(videoTitle, folder, recordMic, recordSystemAudio);
    },
    setCameraSize,
    setCorner,
    flipCamera: (): Promise<void> => flipCamera(),
    recordNow: (): Promise<void> => recordNow(),
    cancel,
    openFloatingWindow: (): Promise<void> => openFloatingWindow(),
    /** The step 2 preview's `<video>` (the ref callback). */
    attachPreview(element: HTMLVideoElement | null): void {
      previewVideo = element;
      connectPreview();
    },
    /** The recording layer's live `<video>`. */
    attachLive(element: HTMLVideoElement | null): void {
      liveVideo = element;
    },
    /** Where the page's bar goes, inside the recording layer: mounts it. */
    attachBarHost(element: HTMLDivElement | null): void {
      barHost = element;
      if (element) mountPageBar();
    },
    retryUpload(): void {
      if (failedJob) void runUpload(failedJob);
    },
    saveToComputer(): void {
      if (!failedJob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(failedJob.video);
      link.download = `${failedJob.title.replace(/[\\/:*?"<>|]+/g, "-")}.${/mp4/.test(failedJob.video.type) ? "mp4" : "webm"}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    },
    async closeUpload(): Promise<void> {
      const confirmed = await hooks?.confirm({
        title: "¿Cerrar sin subir?",
        description: "Si cerrás, esta grabación se pierde. Guardala en tu compu antes.",
        confirmLabel: "Cerrar igual",
      });
      if (!confirmed) return;
      uploading = false;
      failedJob = null;
      update({ upload: null });
    },
  };
}
