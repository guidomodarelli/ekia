/**
 * Reviewing a video on the phone (`/lite/v/<id>`), everything on one iPhone screen: the vertical reel with its
 * controls, the drawing tools (rectangle, circle, red and green, «Atrás»), the comment with its in and out points,
 * text or voice and its verdict, the status (locked while «Claude atento» has the video) and the comments drawer.
 * Scrolling down: the skill that learns from the comments, copy the link and download to Photos.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { For, Show, createEffect, createMemo, createSignal, onSettled, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { CommentSent } from "../../../server/routes/review.ts";
import { useApi } from "../../api/api-context.tsx";
import { createDictation } from "../../lib/dictation.ts";
import { videoLink } from "../../lib/share.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { busyVideoIds, statusLockedText } from "../../../comun/attentive-status.ts";
import { DRAW_COLORS, STATUSES, STORAGE_KEYS, statusOf, type VideoStatus } from "./lite-constants.ts";
import { DEFAULT_FPS, minutesSeconds, timecode } from "./lite-format.ts";
import {
  ChevronDownIcon,
  EllipseIcon,
  MenuIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  RectangleIcon,
  UndoIcon,
} from "./lite-icons.tsx";
import {
  liteKeys,
  skillsQuery,
  videoMetaQuery,
  type LiteVideo,
  type VideoComment,
  type VideoMeta,
} from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { LiteUiContext } from "./lite-ui.tsx";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { BackButton } from "./back-button.tsx";
import { CommentsDrawer } from "./comments-drawer.tsx";
import { InkLayer, isCommentActive } from "./reel-ink.tsx";
import { copyAndSay } from "./share.ts";
import styles from "./lite.module.css";

/** A tap without dragging leaves a comfortably sized shape where it was (as a share of the frame). */
const TAP_SHAPE = { rect: 0.17, ellipse: 0.12 } as const;
/** Smaller than this (as a share of the frame) is a tap, not a drag. */
const TAP_SIZE = 0.03;
/** The cam bubble's width as a share of the frame. */
const CAM_SIZES: Readonly<Record<string, number>> = { S: 0.14, M: 0.2, L: 0.28 };
/** The camera's share of the frame for the size the video was saved with (an unknown one is the middle size). */
const cameraShare = (size: string | null | undefined) => CAM_SIZES[size ?? "M"] ?? 0.2;
/** The cam bubble is resynced when it drifts more than this. */
const CAM_DRIFT_SECONDS = 0.2;
const CAM_SYNC_MS = 700;
/** The frame's shape when the video does not say it yet. */
const DEFAULT_ASPECT = 16 / 9;
/** How long the dictation's hints and its failures stay on screen. */
const HINT_TOAST_MS = 1800;
const DICTATION_TOAST_MS = 4000;

type Tool = "rect" | "ellipse";
/** A box drawn in the reel (Lite only draws rectangles and ellipses): what the ink shows and what the comment sends. */
type DraftBox = { tool: Tool; color: string; x1: number; y1: number; x2: number; y2: number };

/** A share of the frame, kept between 0 and 1. */
const clamp = (value: number): number => Math.max(0, Math.min(1, value));

/** The name the comment goes with (the same as on the computer). */
function authorName(): string {
  const fromServer = (window as unknown as { FELIA_OWNER?: string }).FELIA_OWNER;
  return readPreference(STORAGE_KEYS.name) || fromServer || "Vos";
}

function savedColor(): string {
  const saved = readPreference(STORAGE_KEYS.drawColor);
  return DRAW_COLORS.some((color) => color.value === saved) ? saved! : DRAW_COLORS[0].value;
}

/**
 * The reel screen.
 *
 * @param props the video's id.
 * @returns the screen.
 */
export function ReelPage(props: { id: string }): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useContext(LiteUiContext);
  const meta = useQuery(() => videoMetaQuery(api, props.id));
  const attentive = useAttentiveResponse();
  const skills = useQuery(() => skillsQuery(api));

  const loadedMeta = (): VideoMeta | undefined => (meta.isSuccess ? meta.data : undefined);
  const comments = (): VideoComment[] => loadedMeta()?.comments ?? [];
  const fps = () => {
    const current = loadedMeta();
    if (!current) return DEFAULT_FPS;
    return current.fps || (current.type === "video/mp4" && !current.cam ? 25 : DEFAULT_FPS);
  };

  // ---- the player
  let video!: HTMLVideoElement;
  let camVideo: HTMLVideoElement | undefined;
  let stage!: HTMLDivElement;
  let ink!: SVGSVGElement;
  let scrub!: HTMLDivElement;
  const [currentTime, setCurrentTime] = createSignal(0);
  const [mediaDuration, setMediaDuration] = createSignal(0);
  const [paused, setPaused] = createSignal(true);
  const [started, setStarted] = createSignal(false);
  const [videoFailed, setVideoFailed] = createSignal(false);
  const [videoAspect, setVideoAspect] = createSignal<number | null>(null);
  const [stageSize, setStageSize] = createSignal({ width: 0, height: 0 });
  const duration = () => mediaDuration() || loadedMeta()?.duration || 0;

  // ---- the draft comment
  const [tool, setTool] = createSignal<Tool | null>(null);
  const [color, setColor] = createSignal(savedColor());
  const [shapes, setShapes] = createSignal<DraftBox[]>([]);
  const [drawing, setDrawing] = createSignal<DraftBox | null>(null);
  const [inPoint, setInPoint] = createSignal<number | null>(null);
  const [outPoint, setOutPoint] = createSignal<number | null>(null);
  const [verdict, setVerdict] = createSignal<"good" | "bad" | null>(null);
  const [text, setText] = createSignal("");
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [pendingStatus, setPendingStatus] = createSignal<VideoStatus | null>(null);

  const frame = createMemo(() => {
    const { width, height } = stageSize();
    const current = loadedMeta();
    const aspect = videoAspect() ?? (current?.w && current?.h ? current.w / current.h : DEFAULT_ASPECT);
    let frameWidth = width;
    let frameHeight = width / aspect;
    if (frameHeight > height) {
      frameHeight = height;
      frameWidth = height * aspect;
    }
    return { left: (width - frameWidth) / 2, top: (height - frameHeight) / 2, width: frameWidth, height: frameHeight };
  });
  const activeComments = () =>
    comments().filter((comment) => isCommentActive(comment, currentTime(), selectedId(), paused()));
  const draftShapes = () => [...shapes(), ...(drawing() ? [drawing()!] : [])];

  const pause = (): void => video.pause();
  const togglePlay = (): void => {
    if (video.paused) {
      chooseTool(null);
      video.play().catch((playError: unknown) => console.warn("lite:reel el video no arrancó", playError));
    } else pause();
  };
  const seek = (seconds: number): void => {
    video.currentTime = seconds;
    setCurrentTime(seconds);
    setStarted(true);
  };
  function chooseTool(next: Tool | null): void {
    setTool(next);
    if (next) {
      pause();
      setStarted(true);
    }
  }
  const resetDraft = (): void => {
    setShapes([]);
    setDrawing(null);
    setInPoint(null);
    setOutPoint(null);
    setVerdict(null);
    setText("");
  };

  onSettled(() => {
    const observer = new ResizeObserver(() => setStageSize({ width: stage.clientWidth, height: stage.clientHeight }));
    observer.observe(stage);
    setStageSize({ width: stage.clientWidth, height: stage.clientHeight });
    const camSync = setInterval(() => {
      if (camVideo && !video.paused && Math.abs(camVideo.currentTime - video.currentTime) > CAM_DRIFT_SECONDS)
        camVideo.currentTime = video.currentTime;
    }, CAM_SYNC_MS);
    return () => {
      observer.disconnect();
      clearInterval(camSync);
      video.pause();
      video.removeAttribute("src");
      video.load?.();
    };
  });

  const onLoadedMetadata = (): void => {
    if (video.videoWidth && video.videoHeight) setVideoAspect(video.videoWidth / video.videoHeight);
    if (video.duration === Infinity) {
      // a webm recorded in the browser does not say its duration until it is read to the end
      const backToStart = () => {
        video.removeEventListener("timeupdate", backToStart);
        video.currentTime = 0;
        setMediaDuration(Number.isFinite(video.duration) ? video.duration : 0);
      };
      video.addEventListener("timeupdate", backToStart);
      video.currentTime = 1e7;
    } else setMediaDuration(Number.isFinite(video.duration) ? video.duration : 0);
  };

  // ---- drawing on the frame
  const pointOn = (event: PointerEvent): [number, number] => {
    const box = ink.getBoundingClientRect();
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  };
  const onInkDown = (event: PointerEvent): void => {
    const current = tool();
    if (!current) return;
    event.preventDefault();
    pause();
    setStarted(true);
    if (inPoint() === null) setInPoint(video.currentTime);
    const [x, y] = pointOn(event);
    setDrawing({ tool: current, color: color(), x1: x, y1: y, x2: x, y2: y });
    ink.setPointerCapture?.(event.pointerId);
  };
  const onInkMove = (event: PointerEvent): void => {
    const current = drawing();
    if (!current) return;
    const [x, y] = pointOn(event);
    setDrawing({ ...current, x2: x, y2: y });
  };
  const onInkUp = (): void => {
    const finished = drawing();
    if (!finished) return;
    const shape = { ...finished };
    const kind = shape.tool === "rect" ? "rect" : "ellipse";
    if (Math.abs(shape.x2 - shape.x1) < TAP_SIZE && Math.abs(shape.y2 - shape.y1) < TAP_SIZE) {
      const { width, height } = frame();
      const horizontal = TAP_SHAPE[kind];
      const vertical = horizontal * (width / (height || 1)) * (kind === "rect" ? 0.7 : 1);
      shape.x1 -= horizontal;
      shape.x2 += horizontal;
      shape.y1 -= vertical;
      shape.y2 += vertical;
    }
    for (const key of ["x1", "y1", "x2", "y2"] as const) shape[key] = +Math.max(0, Math.min(1, shape[key])).toFixed(4);
    setDrawing(null);
    setShapes((current) => [...current, shape]);
  };

  // ---- scrubbing
  let scrubbing = false;
  const seekToPointer = (event: PointerEvent): void => {
    const box = scrub.getBoundingClientRect();
    if (!duration() || !box.width) return;
    seek(Math.max(0, Math.min(duration(), ((event.clientX - box.left) / box.width) * duration())));
  };

  // ---- the comment
  const dictation = createDictation({
    target: () => ({ read: text, write: setText }),
    onStart: () => {
      pause();
      if (inPoint() === null) setInPoint(video.currentTime);
    },
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (notice) => ui.toast(notice, DICTATION_TOAST_MS),
  });
  // the reel has no room for a line under the box: what the dictation is doing goes in a toast
  createEffect(dictation.hint, (hint) => {
    if (hint === "listening") ui.toast("Hablá… tocá de nuevo para terminar", HINT_TOAST_MS);
    else if (hint === "transcribing") ui.toast("Pasando a texto…", HINT_TOAST_MS);
  });
  const postComment = useMutation(() => ({
    mutationKey: ["lite", "comment"],
    mutationFn: (body: CommentSent): Promise<VideoMeta> =>
      api.call(api.rpc.api.comment[":vid"].$post({ param: { vid: props.id }, json: body })),
  }));
  async function sendComment(): Promise<void> {
    const written = text().trim();
    if (!written && !shapes().length) {
      ui.toast("Escribí algo o dibujá sobre el video");
      return;
    }
    if (dictation.recording()) dictation.stop();
    try {
      const saved = await postComment.mutate({
        name: authorName(),
        text: written,
        t: inPoint() ?? currentTime(),
        out: outPoint(),
        draw: shapes(),
        pin: null,
        verdict: verdict(),
      });
      queryClient.setQueryData(liteKeys.meta(props.id), saved);
      queryClient.setQueryData<LiteVideo[]>(liteKeys.videos, (rows) =>
        rows?.map((row) => (row.vid === props.id ? { ...row, comments: (saved.comments ?? []).length } : row)),
      );
      resetDraft();
      setTool(null);
      ui.toast("Comentario guardado");
    } catch (commentError) {
      ui.toast(reasonForPerson(commentError), 4000);
    }
  }
  const undo = (): void => {
    if (shapes().length) setShapes((current) => current.slice(0, -1));
    else if (outPoint() !== null) setOutPoint(null);
    else if (inPoint() !== null) setInPoint(null);
    else ui.toast("No hay nada para deshacer");
  };
  const markIn = (): void => {
    const now = video.currentTime;
    setInPoint(now);
    if (outPoint() !== null && outPoint()! <= now) setOutPoint(null);
  };
  const markOut = (): void => {
    const start = inPoint() ?? 0;
    if (video.currentTime <= start) {
      ui.toast("La salida va después de la entrada");
      return;
    }
    setInPoint(start);
    setOutPoint(video.currentTime);
  };

  // ---- status, locked while «Claude atento» has the video (the server answers 409 too)
  const statusLocked = () => busyVideoIds(attentive(), [props.id]).length > 0;
  const shownStatus = (): VideoStatus => pendingStatus() ?? statusOf(loadedMeta()?.status);
  const saveStatus = useMutation(() => ({
    mutationKey: ["lite", "status"],
    mutationFn: (status: VideoStatus): Promise<VideoMeta> =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: props.id }, json: { status: status || null } })),
  }));
  async function changeStatus(next: VideoStatus, select: HTMLSelectElement): Promise<void> {
    const previous = statusOf(loadedMeta()?.status);
    setPendingStatus(next);
    try {
      const saved = await saveStatus.mutate(next);
      queryClient.setQueryData(liteKeys.meta(props.id), saved);
      queryClient.setQueryData<LiteVideo[]>(liteKeys.videos, (rows) =>
        rows?.map((row) => (row.vid === props.id ? { ...row, status: next || null } : row)),
      );
      ui.toast(next ? `Estado: ${STATUSES[next].label}` : "Sin estado");
    } catch (statusError) {
      console.error(`lite:changeStatus no se pudo guardar el estado «${next}» del video ${props.id}`, statusError);
      select.value = previous;
      ui.toast(reasonForPerson(statusError), 4000);
    } finally {
      setPendingStatus(null);
    }
  }

  // ---- skill
  const saveSkill = useMutation(() => ({
    mutationKey: ["lite", "skill"],
    mutationFn: (skill: string): Promise<VideoMeta> =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: props.id }, json: { skill: skill || null } })),
  }));
  const skillOptions = () => (skills.isSuccess ? (skills.data ?? []) : []);
  async function changeSkill(value: string, select: HTMLSelectElement): Promise<void> {
    try {
      const saved = await saveSkill.mutate(value);
      queryClient.setQueryData<VideoMeta>(liteKeys.meta(props.id), (current) => ({ ...current!, ...saved }));
      const name = skillOptions().find((skill) => skill.value === value)?.name ?? value;
      ui.toast(value ? `Skill: ${name}` : "Sin skill");
    } catch (skillError) {
      select.value = loadedMeta()?.skill ?? "";
      ui.toast(`No se pudo guardar la skill: ${reasonForPerson(skillError)}`, 4000);
    }
  }

  const pickComment = (picked: VideoComment): void => {
    setSelectedId(picked.id);
    pause();
    seek(picked.t);
    setDrawerOpen(false);
  };

  const camWidth = () => frame().width * cameraShare(loadedMeta()?.camSize);
  const info = () => {
    const current = loadedMeta();
    if (!current) return "";
    return [
      current.created &&
        new Date(current.created).toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric" }),
      current.duration && minutesSeconds(current.duration),
      current.author,
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const progress = () => (duration() ? Math.min(100, (currentTime() / duration()) * 100) : 0);
  const percentOf = (seconds: number) => (duration() ? (seconds / duration()) * 100 : 0);

  return (
    <section class={styles.reel}>
      <div class={styles.fold}>
        <header class={styles.reelTop}>
          <BackButton fallback="/lite" />
          <h1>{loadedMeta()?.title || (meta.isSuccess ? "Video" : "")}</h1>
          <label
            class={[styles.statusPill, statusLocked() && styles.statusLocked]}
            title={statusLocked() ? statusLockedText(1, 1) : ""}
            onClick={() => {
              if (statusLocked()) ui.toast(statusLockedText(1, 1));
            }}
          >
            <i class={styles.dot} style={{ background: STATUSES[shownStatus()].color }} />
            <span>{STATUSES[shownStatus()].label}</span>
            <ChevronDownIcon />
            <select
              aria-label="Estado"
              value={shownStatus()}
              disabled={statusLocked() || !meta.isSuccess}
              onChange={(event) => void changeStatus(statusOf(event.currentTarget.value), event.currentTarget)}
            >
              <For each={Object.entries(STATUSES)}>
                {([value, status]) => <option value={value}>{status.label}</option>}
              </For>
            </select>
          </label>
          <button
            type="button"
            class={[styles.iconButton, styles.menuButton]}
            aria-label={comments().length ? `Comentarios (${comments().length})` : "Comentarios"}
            onClick={() => setDrawerOpen(true)}
          >
            <MenuIcon />
            <Show when={comments().length}>
              <span class={styles.menuCount} aria-hidden="true">
                {comments().length}
              </span>
            </Show>
          </button>
        </header>
        <Show when={meta.isError}>
          <div class={styles.noticeBox}>
            <ApiErrorNotice title="No se pudo abrir el video." error={meta.error} onRetry={() => meta.refetch()} />
          </div>
        </Show>
        <div
          class={styles.stage}
          ref={(element) => (stage = element)}
          onClick={(event) => {
            if (!tool() && !(event.target as Element).closest("button")) togglePlay();
          }}
        >
          <video
            ref={(element) => (video = element)}
            class={styles.video}
            playsinline
            webkit-playsinline=""
            preload="metadata"
            poster={`/thumb/${props.id}`}
            src={`/raw/${props.id}`}
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={() => setCurrentTime(video.currentTime)}
            onSeeking={() => setCurrentTime(video.currentTime)}
            onSeeked={() => {
              setCurrentTime(video.currentTime);
              if (camVideo) camVideo.currentTime = video.currentTime;
            }}
            onPlay={() => {
              setPaused(false);
              setStarted(true);
              if (camVideo) {
                camVideo.currentTime = video.currentTime;
                camVideo
                  .play()
                  .catch((playError: unknown) => console.warn("lite:reel la cámara no arrancó", playError));
              }
            }}
            onPause={() => {
              setPaused(true);
              camVideo?.pause();
            }}
            onError={() => setVideoFailed(true)}
          />
          <Show when={loadedMeta()?.cam}>
            <div
              class={styles.camBubble}
              style={{
                width: `${camWidth()}px`,
                left: `${frame().left + frame().width * 0.03}px`,
                top: `${frame().top + frame().height * 0.86 - camWidth()}px`,
              }}
            >
              <video
                ref={(element) => (camVideo = element)}
                muted
                playsinline
                preload="auto"
                src={`/cam/${props.id}`}
              />
            </div>
          </Show>
          <svg
            ref={(element) => (ink = element)}
            class={[styles.ink, !!tool() && styles.inkOn]}
            style={{
              left: `${frame().left}px`,
              top: `${frame().top}px`,
              width: `${frame().width}px`,
              height: `${frame().height}px`,
            }}
            viewBox={`0 0 ${frame().width || 1} ${frame().height || 1}`}
            onPointerDown={onInkDown}
            onPointerMove={onInkMove}
            onPointerUp={onInkUp}
          >
            <InkLayer comments={activeComments()} draft={draftShapes()} width={frame().width} height={frame().height} />
          </svg>
          <Show when={!started()}>
            <button type="button" class={styles.bigPlay} aria-label="Reproducir" onClick={togglePlay}>
              <PlayIcon color="#121215" />
            </button>
          </Show>
          <Show when={videoFailed()}>
            <p class={styles.videoNotice}>Este video no se puede ver en el celu. Abrilo en la compu.</p>
          </Show>
        </div>
        <div class={styles.controls}>
          <button type="button" class={styles.iconButton} aria-label="Reproducir o pausar" onClick={togglePlay}>
            {paused() ? <PlayIcon /> : <PauseIcon />}
          </button>
          <div
            class={styles.scrub}
            ref={(element) => (scrub = element)}
            onPointerDown={(event) => {
              scrubbing = true;
              scrub.setPointerCapture?.(event.pointerId);
              setSelectedId(null);
              seekToPointer(event);
            }}
            onPointerMove={(event) => {
              if (scrubbing) seekToPointer(event);
            }}
            onPointerUp={() => (scrubbing = false)}
          >
            <div class={styles.track}>
              <i class={styles.played} style={{ width: `${progress()}%` }} />
              <Show when={inPoint() !== null}>
                <i
                  class={styles.range}
                  style={{
                    left: `${percentOf(inPoint()!)}%`,
                    width: `${Math.max(0.8, percentOf((outPoint() ?? inPoint()!) - inPoint()!))}%`,
                  }}
                />
              </Show>
            </div>
            <div class={styles.markers}>
              <Show when={duration()}>
                <For each={comments()}>
                  {(marked) => (
                    <i
                      class={marked.out != null ? styles.markerRange : styles.marker}
                      style={{
                        left: `${percentOf(marked.t)}%`,
                        ...(marked.out != null ? { width: `${Math.max(1, percentOf(marked.out - marked.t))}%` } : {}),
                        background: marked.color || "#fff",
                      }}
                    />
                  )}
                </For>
              </Show>
            </div>
            <b class={styles.playhead} style={{ left: `${progress()}%` }} />
          </div>
          <span class={styles.clock}>
            {minutesSeconds(currentTime())} / {minutesSeconds(duration())}
          </span>
        </div>
        <div class={styles.tools}>
          <button
            type="button"
            class={[styles.toolButton, tool() === "rect" && styles.toolOn]}
            aria-pressed={tool() === "rect" ? "true" : "false"}
            onClick={() => chooseTool(tool() === "rect" ? null : "rect")}
          >
            <RectangleIcon />
            <span>Rectángulo</span>
          </button>
          <button
            type="button"
            class={[styles.toolButton, tool() === "ellipse" && styles.toolOn]}
            aria-pressed={tool() === "ellipse" ? "true" : "false"}
            onClick={() => chooseTool(tool() === "ellipse" ? null : "ellipse")}
          >
            <EllipseIcon />
            <span>Círculo</span>
          </button>
          <div class={styles.colors}>
            <For each={DRAW_COLORS}>
              {(option) => (
                <button
                  type="button"
                  class={[styles.color, color() === option.value && styles.colorOn]}
                  style={{ background: option.value }}
                  aria-label={option.name}
                  aria-pressed={color() === option.value ? "true" : "false"}
                  onClick={() => {
                    setColor(option.value);
                    savePreference(STORAGE_KEYS.drawColor, option.value);
                    if (!tool()) chooseTool("rect");
                  }}
                />
              )}
            </For>
          </div>
          <button type="button" class={styles.undoButton} onClick={undo}>
            <UndoIcon />
            Atrás
          </button>
        </div>
        <div class={styles.composer}>
          <div class={styles.rangeLine}>
            <button type="button" class={[styles.inOut, inPoint() !== null && styles.inOutSet]} onClick={markIn}>
              Entrada
            </button>
            <button type="button" class={[styles.inOut, outPoint() !== null && styles.inOutSet]} onClick={markOut}>
              Salida
            </button>
            <span class={styles.rangeText}>
              {inPoint() === null
                ? ""
                : outPoint() !== null
                  ? `${timecode(inPoint(), fps())} → ${timecode(outPoint(), fps())}`
                  : `desde ${timecode(inPoint(), fps())}`}
            </span>
            <Show when={inPoint() !== null}>
              <button
                type="button"
                class={styles.rangeClear}
                onClick={() => {
                  setInPoint(null);
                  setOutPoint(null);
                }}
              >
                Quitar
              </button>
            </Show>
          </div>
          <div class={styles.textBox}>
            <textarea
              aria-label="Comentario"
              placeholder="Escribí o tocá el micrófono y hablá"
              enterkeyhint="done"
              value={text()}
              onInput={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
            <button
              type="button"
              class={[styles.mic, dictation.recording() && styles.micOn]}
              aria-label="Dictar"
              aria-pressed={dictation.recording() ? "true" : "false"}
              onClick={() => void dictation.toggle()}
            >
              <MicIcon />
            </button>
          </div>
          <div class={styles.commentActions}>
            <button
              type="button"
              class={[styles.verdict, verdict() === "good" && styles.verdictGood]}
              aria-pressed={verdict() === "good" ? "true" : "false"}
              onClick={() => setVerdict((current) => (current === "good" ? null : "good"))}
            >
              ✓ Bien
            </button>
            <button
              type="button"
              class={[styles.verdict, verdict() === "bad" && styles.verdictBad]}
              aria-pressed={verdict() === "bad" ? "true" : "false"}
              onClick={() => setVerdict((current) => (current === "bad" ? null : "bad"))}
            >
              ✗ Mal
            </button>
            <button
              type="button"
              class={styles.send}
              disabled={postComment.isPending || !meta.isSuccess}
              onClick={() => void sendComment()}
            >
              Comentar en <span>{timecode(inPoint() ?? currentTime(), fps())}</span>
            </button>
          </div>
        </div>
      </div>
      <div class={styles.more}>
        <p class={styles.sectionLabel}>Skill que aprende de tus comentarios</p>
        <select
          class={styles.skillSelect}
          aria-label="Skill que aprende de tus comentarios"
          value={loadedMeta()?.skill ?? ""}
          disabled={!meta.isSuccess}
          onChange={(event) => void changeSkill(event.currentTarget.value, event.currentTarget)}
        >
          <option value="">Sin elegir</option>
          <For each={skillOptions()}>{(skill) => <option value={skill.value}>{skill.name}</option>}</For>
        </select>
        <p class={styles.note}>Claude anota lo que comentás en esa skill: qué, cuándo, si está bien o mal y por qué.</p>
        <p class={styles.sectionLabel}>Este video</p>
        <div class={styles.actionGroup}>
          <button
            type="button"
            class={styles.actionRow}
            onClick={() => void copyAndSay(videoLink(props.id), ui, "Link copiado")}
          >
            <b>Copiar link</b>
            <small>Para mandarlo por WhatsApp o mail</small>
          </button>
          <button
            type="button"
            class={styles.actionRow}
            onClick={() => ui.download([{ vid: props.id, title: loadedMeta()?.title ?? "Video" }])}
          >
            <b>Descargar video</b>
            <small>Va a Fotos, en la misma calidad que en la compu</small>
          </button>
        </div>
        <p class={styles.note}>{info()}</p>
      </div>
      <Show when={drawerOpen()}>
        <CommentsDrawer
          comments={comments()}
          selectedId={selectedId()}
          fps={fps()}
          onPick={pickComment}
          onClose={() => setDrawerOpen(false)}
        />
      </Show>
      <Show when={meta.isPending}>
        <span class={styles.visuallyHidden} role="status">
          Abriendo el video…
        </span>
      </Show>
    </section>
  );
}
