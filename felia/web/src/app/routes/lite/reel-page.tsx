/**
 * Reviewing a video on the phone (`/lite/v/<id>`), everything on one iPhone screen: the vertical reel with its
 * controls, the drawing tools (rectangle, circle, red and green, «Atrás»), the comment with its in and out points,
 * text or voice and its verdict, the status (locked while «Claude atento» has the video) and the comments drawer.
 * Scrolling down: the skill that learns from the comments, copy the link and download to Photos.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Circle, Menu, Mic, Pause, Play, RectangleHorizontal, Undo2, ChevronDown } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "cn";
import type { CommentSent } from "../../../server/routes/review.ts";
import { busyVideoIds, statusLockedText } from "../../../comun/attentive-status.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { AutoGrowTextarea, SelectField } from "../../../ui/fields.tsx";
import { StatusDot } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { videoLink } from "../../lib/share.ts";
import { useDictation } from "../../lib/use-dictation.ts";
import { BackButton } from "./back-button.tsx";
import { CommentsDrawer } from "./comments-drawer.tsx";
import { BOTTOM_SAFE_AREA, INK_BUTTON, TOP_BAR, TOP_BAR_TITLE } from "./lite-classes.ts";
import { DRAW_COLORS, HINT_TOAST_MS, STATUSES, STORAGE_KEYS, statusOf, type VideoStatus } from "./lite-constants.ts";
import { DEFAULT_FPS, minutesSeconds, timecode } from "./lite-format.ts";
import {
  liteKeys,
  skillsQuery,
  videoMetaQuery,
  type LiteVideo,
  type VideoComment,
  type VideoMeta,
} from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { useLiteUi } from "./lite-ui.tsx";
import { InkLayer, isCommentActive } from "./reel-ink.tsx";
import { copyAndSay } from "./share.ts";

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
/** How long the dictation's failures stay on screen. */
const DICTATION_TOAST_MS = 4000;
/** An mp4 uploaded from the computer without a camera was exported at 25 fps (the same rule as the review page). */
const UPLOADED_MP4_FPS = 25;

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

/** A small control of the composer (Entrada, Salida): violet and glowing once it is set. */
const IN_OUT =
  "h-[34px] flex-none rounded-[10px] border-line bg-paper px-[13px] text-[13.5px] font-semibold text-ink-mute data-set:animate-glow data-set:border-brand data-set:bg-brand data-set:text-white hover:data-set:bg-brand";
/** A verdict button; pressed, it takes the verdict's color. */
const VERDICT = "h-[46px] flex-1 rounded-[13px] border-line bg-white text-[15px] font-semibold";
/** A drawing tool: an icon with its name under it. */
const TOOL =
  "h-[50px] w-16 flex-none flex-col gap-0.5 rounded-[13px] border-line bg-paper aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper hover:aria-pressed:bg-ink [&_span]:text-[10px] [&_span]:font-semibold [&_span]:text-ink-soft aria-pressed:[&_span]:text-paper/75 [&_svg]:size-[21px]";

/**
 * The reel screen.
 *
 * @param props the video's id.
 * @returns the screen.
 */
export function ReelPage({ id }: { id: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useLiteUi();
  const meta = useQuery(videoMetaQuery(api, id));
  const attentive = useAttentiveResponse();
  const skills = useQuery(skillsQuery(api));

  const loadedMeta: VideoMeta | undefined = meta.isSuccess ? meta.data : undefined;
  const comments: VideoComment[] = loadedMeta?.comments ?? [];
  const fps = !loadedMeta
    ? DEFAULT_FPS
    : loadedMeta.fps || (loadedMeta.type === "video/mp4" && !loadedMeta.cam ? UPLOADED_MP4_FPS : DEFAULT_FPS);

  // ---- the player
  const video = useRef<HTMLVideoElement | null>(null);
  const camVideo = useRef<HTMLVideoElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const ink = useRef<SVGSVGElement | null>(null);
  const scrub = useRef<HTMLDivElement | null>(null);
  const scrubbing = useRef(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [paused, setPaused] = useState(true);
  const [started, setStarted] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoAspect, setVideoAspect] = useState<number | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const duration = mediaDuration || loadedMeta?.duration || 0;

  // ---- the draft comment
  const [tool, setTool] = useState<Tool | null>(null);
  const [color, setColor] = useState(savedColor);
  const [shapes, setShapes] = useState<DraftBox[]>([]);
  const [drawing, setDrawing] = useState<DraftBox | null>(null);
  const [inPoint, setInPoint] = useState<number | null>(null);
  const [outPoint, setOutPoint] = useState<number | null>(null);
  const [verdict, setVerdict] = useState<"good" | "bad" | null>(null);
  const [text, setText] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<VideoStatus | null>(null);

  const aspect = videoAspect ?? (loadedMeta?.w && loadedMeta?.h ? loadedMeta.w / loadedMeta.h : DEFAULT_ASPECT);
  let frameWidth = stageSize.width;
  let frameHeight = stageSize.width / aspect;
  if (frameHeight > stageSize.height) {
    frameHeight = stageSize.height;
    frameWidth = stageSize.height * aspect;
  }
  const frame = {
    left: (stageSize.width - frameWidth) / 2,
    top: (stageSize.height - frameHeight) / 2,
    width: frameWidth,
    height: frameHeight,
  };
  const activeComments = comments.filter((comment) => isCommentActive(comment, currentTime, selectedId, paused));
  const draftShapes = drawing ? [...shapes, drawing] : shapes;

  const pause = (): void => video.current?.pause();
  function chooseTool(next: Tool | null): void {
    setTool(next);
    if (next) {
      pause();
      setStarted(true);
    }
  }
  const togglePlay = (): void => {
    const player = video.current;
    if (!player) return;
    if (player.paused) {
      chooseTool(null);
      player.play().catch((playError: unknown) => console.warn("lite:reel el video no arrancó", playError));
    } else pause();
  };
  const seek = (seconds: number): void => {
    if (video.current) video.current.currentTime = seconds;
    setCurrentTime(seconds);
    setStarted(true);
  };
  const playheadNow = (): number => video.current?.currentTime ?? currentTime;
  const resetDraft = (): void => {
    setShapes([]);
    setDrawing(null);
    setInPoint(null);
    setOutPoint(null);
    setVerdict(null);
    setText("");
  };

  useEffect(() => {
    const stageElement = stage.current;
    const player = video.current;
    if (!stageElement || !player) return;
    const measure = () => setStageSize({ width: stageElement.clientWidth, height: stageElement.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(stageElement);
    measure();
    const camSync = setInterval(() => {
      const cam = camVideo.current;
      if (cam && !player.paused && Math.abs(cam.currentTime - player.currentTime) > CAM_DRIFT_SECONDS)
        cam.currentTime = player.currentTime;
    }, CAM_SYNC_MS);
    return () => {
      observer.disconnect();
      clearInterval(camSync);
      player.pause();
      player.removeAttribute("src");
      player.load?.();
    };
  }, []);

  const onLoadedMetadata = (player: HTMLVideoElement): void => {
    if (player.videoWidth && player.videoHeight) setVideoAspect(player.videoWidth / player.videoHeight);
    if (player.duration === Infinity) {
      // a webm recorded in the browser does not say its duration until it is read to the end
      const backToStart = () => {
        player.removeEventListener("timeupdate", backToStart);
        player.currentTime = 0;
        setMediaDuration(Number.isFinite(player.duration) ? player.duration : 0);
      };
      player.addEventListener("timeupdate", backToStart);
      player.currentTime = 1e7;
    } else setMediaDuration(Number.isFinite(player.duration) ? player.duration : 0);
  };

  // ---- drawing on the frame
  const pointOn = (event: ReactPointerEvent): [number, number] => {
    const box = ink.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return [0, 0];
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  };
  const onInkDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!tool) return;
    event.preventDefault();
    pause();
    setStarted(true);
    if (inPoint === null) setInPoint(playheadNow());
    const [x, y] = pointOn(event);
    setDrawing({ tool, color, x1: x, y1: y, x2: x, y2: y });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onInkMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!drawing) return;
    const [x, y] = pointOn(event);
    setDrawing({ ...drawing, x2: x, y2: y });
  };
  const onInkUp = (): void => {
    if (!drawing) return;
    const shape = { ...drawing };
    const kind = shape.tool === "rect" ? "rect" : "ellipse";
    if (Math.abs(shape.x2 - shape.x1) < TAP_SIZE && Math.abs(shape.y2 - shape.y1) < TAP_SIZE) {
      const horizontal = TAP_SHAPE[kind];
      const vertical = horizontal * (frame.width / (frame.height || 1)) * (kind === "rect" ? 0.7 : 1);
      shape.x1 -= horizontal;
      shape.x2 += horizontal;
      shape.y1 -= vertical;
      shape.y2 += vertical;
    }
    for (const key of ["x1", "y1", "x2", "y2"] as const) shape[key] = +clamp(shape[key]).toFixed(4);
    setDrawing(null);
    setShapes((current) => [...current, shape]);
  };

  // ---- scrubbing
  const seekToPointer = (event: ReactPointerEvent): void => {
    const box = scrub.current?.getBoundingClientRect();
    if (!duration || !box?.width) return;
    seek(Math.max(0, Math.min(duration, ((event.clientX - box.left) / box.width) * duration)));
  };

  // ---- the comment
  const dictation = useDictation({
    target: () => ({ read: () => text, write: setText }),
    onStart: () => {
      pause();
      if (inPoint === null) setInPoint(playheadNow());
    },
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (notice) => ui.toast(notice, DICTATION_TOAST_MS),
  });
  // the reel has no room for a line under the box: what the dictation is doing goes in a toast
  const dictationHint = dictation.hint;
  const showHint = useEffectEvent((hint: typeof dictationHint) => {
    if (hint === "listening") ui.toast("Hablá… tocá de nuevo para terminar", HINT_TOAST_MS);
    else if (hint === "transcribing") ui.toast("Pasando a texto…", HINT_TOAST_MS);
  });
  useEffect(() => showHint(dictationHint), [dictationHint]);

  const postComment = useMutation({
    mutationKey: ["lite", "comment"],
    mutationFn: (body: CommentSent): Promise<VideoMeta> =>
      api.call(api.rpc.api.comment[":vid"].$post({ param: { vid: id }, json: body })),
  });
  async function sendComment(): Promise<void> {
    const written = text.trim();
    if (!written && !shapes.length) {
      ui.toast("Escribí algo o dibujá sobre el video");
      return;
    }
    if (dictation.recording) dictation.stop();
    try {
      const saved = await postComment.mutateAsync({
        name: authorName(),
        text: written,
        t: inPoint ?? currentTime,
        out: outPoint,
        draw: shapes,
        pin: null,
        verdict,
      });
      queryClient.setQueryData(liteKeys.meta(id), saved);
      queryClient.setQueryData<LiteVideo[]>(liteKeys.videos, (rows) =>
        rows?.map((row) => (row.vid === id ? { ...row, comments: (saved.comments ?? []).length } : row)),
      );
      resetDraft();
      setTool(null);
      ui.toast("Comentario guardado");
    } catch (commentError) {
      ui.fail(reasonForPerson(commentError));
    }
  }
  const undo = (): void => {
    if (shapes.length) setShapes((current) => current.slice(0, -1));
    else if (outPoint !== null) setOutPoint(null);
    else if (inPoint !== null) setInPoint(null);
    else ui.toast("No hay nada para deshacer");
  };
  const markIn = (): void => {
    const now = playheadNow();
    setInPoint(now);
    if (outPoint !== null && outPoint <= now) setOutPoint(null);
  };
  const markOut = (): void => {
    const start = inPoint ?? 0;
    const now = playheadNow();
    if (now <= start) {
      ui.toast("La salida va después de la entrada");
      return;
    }
    setInPoint(start);
    setOutPoint(now);
  };

  // ---- status, locked while «Claude atento» has the video (the server answers 409 too)
  const statusLocked = busyVideoIds(attentive, [id]).length > 0;
  const savedStatus = statusOf(loadedMeta?.status);
  const shownStatus: VideoStatus = pendingStatus ?? savedStatus;
  const saveStatus = useMutation({
    mutationKey: ["lite", "status"],
    mutationFn: (status: VideoStatus): Promise<VideoMeta> =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: id }, json: { status: status || null } })),
  });
  async function changeStatus(next: VideoStatus): Promise<void> {
    setPendingStatus(next);
    try {
      const saved = await saveStatus.mutateAsync(next);
      queryClient.setQueryData(liteKeys.meta(id), saved);
      queryClient.setQueryData<LiteVideo[]>(liteKeys.videos, (rows) =>
        rows?.map((row) => (row.vid === id ? { ...row, status: next || null } : row)),
      );
      setPendingStatus(null);
      ui.toast(next ? `Estado: ${STATUSES[next].label}` : "Sin estado");
    } catch (statusError) {
      // the select goes back to the saved status by itself (it shows the saved one once nothing is pending)
      setPendingStatus(null);
      console.error(`lite:changeStatus no se pudo guardar el estado «${next}» del video ${id}`, statusError);
      ui.fail(reasonForPerson(statusError));
    }
  }

  // ---- skill
  const saveSkill = useMutation({
    mutationKey: ["lite", "skill"],
    mutationFn: (skill: string): Promise<VideoMeta> =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: id }, json: { skill: skill || null } })),
  });
  const skillOptions = skills.isSuccess ? skills.data : [];
  async function changeSkill(value: string): Promise<void> {
    try {
      const saved = await saveSkill.mutateAsync(value);
      queryClient.setQueryData<VideoMeta>(liteKeys.meta(id), (current) => ({ ...current, ...saved }));
      const name = skillOptions.find((skill) => skill.value === value)?.name ?? value;
      ui.toast(value ? `Skill: ${name}` : "Sin skill");
    } catch (skillError) {
      ui.fail(`No se pudo guardar la skill: ${reasonForPerson(skillError)}`);
    }
  }

  const pickComment = (picked: VideoComment): void => {
    setSelectedId(picked.id);
    pause();
    seek(picked.t);
    setDrawerOpen(false);
  };

  const camWidth = frame.width * cameraShare(loadedMeta?.camSize);
  const info = loadedMeta
    ? [
        loadedMeta.created &&
          new Date(loadedMeta.created).toLocaleDateString("es-AR", {
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
        loadedMeta.duration && minutesSeconds(loadedMeta.duration),
        loadedMeta.author,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const progress = duration ? Math.min(100, (currentTime / duration) * 100) : 0;
  const percentOf = (seconds: number) => (duration ? (seconds / duration) * 100 : 0);
  const commentPoint = inPoint ?? currentTime;

  return (
    <section className="bg-paper">
      {/* the fold: video and controls in exactly one phone screen, following Safari's bars (dvh) */}
      <div
        className="flex h-dvh flex-col pt-[env(safe-area-inset-top,0px)]"
        style={{ paddingBottom: BOTTOM_SAFE_AREA }}
      >
        <header className={TOP_BAR}>
          <BackButton fallback="/lite" />
          <h1 className={TOP_BAR_TITLE}>{loadedMeta?.title || (meta.isSuccess ? "Video" : "")}</h1>
          <label
            className={cn(
              "relative flex h-[34px] flex-none items-center gap-1.5 rounded-full border border-line bg-white pr-2.5 pl-[11px] text-[13.5px] font-semibold whitespace-nowrap",
              statusLocked && "opacity-55",
            )}
            title={statusLocked ? statusLockedText(1, 1) : ""}
            onClick={() => {
              if (statusLocked) ui.toast(statusLockedText(1, 1));
            }}
          >
            <StatusDot tone={STATUSES[shownStatus].tone} />
            <span>{STATUSES[shownStatus].label}</span>
            <ChevronDown className="size-3 text-ink-mute" strokeWidth={2.4} aria-hidden="true" />
            <SelectField
              aria-label="Estado"
              value={shownStatus}
              disabled={statusLocked || !meta.isSuccess}
              options={Object.entries(STATUSES).map(([value, status]) => ({ value, label: status.label }))}
              onValueChange={(value) => void changeStatus(statusOf(value))}
              className={cn(
                "absolute inset-0 opacity-0 has-[select:disabled]:opacity-0 [&>select]:h-full [&>select]:w-full [&>select]:appearance-none",
                statusLocked && "pointer-events-none",
              )}
            />
          </label>
          <Button
            variant="ghost"
            size="icon"
            className="relative size-11 flex-none rounded-xl text-ink [&_svg]:size-[22px]"
            aria-label={comments.length ? `Comentarios (${comments.length})` : "Comentarios"}
            onClick={() => setDrawerOpen(true)}
          >
            <Menu strokeWidth={2.1} aria-hidden="true" />
            {comments.length ? (
              <span
                className="absolute top-1 right-px h-[19px] min-w-[19px] rounded-[10px] bg-brand px-[5px] text-center text-[11px] leading-[19px] font-semibold text-white"
                aria-hidden="true"
              >
                {comments.length}
              </span>
            ) : null}
          </Button>
        </header>
        {meta.isError ? (
          <div className="px-4">
            <ApiErrorNotice title="No se pudo abrir el video." error={meta.error} onRetry={() => void meta.refetch()} />
          </div>
        ) : null}
        <div
          ref={stage}
          className="relative min-h-[120px] flex-auto overflow-hidden bg-stage"
          onClick={(event) => {
            if (!tool && !(event.target as Element).closest("button")) togglePlay();
          }}
        >
          <video
            ref={video}
            className="absolute inset-0 size-full bg-stage object-contain"
            playsInline
            webkit-playsinline=""
            preload="metadata"
            poster={`/thumb/${id}`}
            src={`/raw/${id}`}
            onLoadedMetadata={(event) => onLoadedMetadata(event.currentTarget)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onSeeking={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onSeeked={(event) => {
              setCurrentTime(event.currentTarget.currentTime);
              if (camVideo.current) camVideo.current.currentTime = event.currentTarget.currentTime;
            }}
            onPlay={(event) => {
              setPaused(false);
              setStarted(true);
              const cam = camVideo.current;
              if (cam) {
                cam.currentTime = event.currentTarget.currentTime;
                cam.play().catch((playError: unknown) => console.warn("lite:reel la cámara no arrancó", playError));
              }
            }}
            onPause={() => {
              setPaused(true);
              camVideo.current?.pause();
            }}
            onError={() => setVideoFailed(true)}
          />
          {loadedMeta?.cam ? (
            <div
              className="absolute aspect-square overflow-hidden rounded-full bg-black shadow-[0_0_0_3px_rgba(255,255,255,0.9)]"
              style={{
                width: `${camWidth}px`,
                left: `${frame.left + frame.width * 0.03}px`,
                top: `${frame.top + frame.height * 0.86 - camWidth}px`,
              }}
            >
              <video
                ref={camVideo}
                muted
                playsInline
                preload="auto"
                src={`/cam/${id}`}
                className="size-full object-cover"
              />
            </div>
          ) : null}
          <svg
            ref={ink}
            className={cn("pointer-events-none absolute overflow-visible", tool && "pointer-events-auto touch-none")}
            style={{
              left: `${frame.left}px`,
              top: `${frame.top}px`,
              width: `${frame.width}px`,
              height: `${frame.height}px`,
            }}
            viewBox={`0 0 ${frame.width || 1} ${frame.height || 1}`}
            onPointerDown={onInkDown}
            onPointerMove={onInkMove}
            onPointerUp={onInkUp}
          >
            <InkLayer comments={activeComments} draft={draftShapes} width={frame.width} height={frame.height} />
          </svg>
          {!started ? (
            <IconButton
              label="Reproducir"
              noTooltip
              icon={<Play className="ml-1 size-[30px] text-ink" fill="currentColor" strokeWidth={0} />}
              className="absolute top-1/2 left-1/2 size-[78px] -translate-1/2 rounded-full bg-white/94 shadow-[0_8px_30px_rgba(0,0,0,0.35)] hover:bg-white active:scale-95"
              onClick={togglePlay}
            />
          ) : null}
          {videoFailed ? (
            <p className="absolute inset-x-3 bottom-3 rounded-xl bg-ink/85 px-3 py-2 text-center text-[13px] text-white">
              Este video no se puede ver en el celu. Abrilo en la compu.
            </p>
          ) : null}
        </div>
        <div className="flex h-12 flex-none items-center gap-2.5 bg-stage pr-3 pl-1 text-paper">
          <IconButton
            label="Reproducir o pausar"
            noTooltip
            icon={
              paused ? (
                <Play className="size-[22px]" fill="currentColor" strokeWidth={0} />
              ) : (
                <Pause className="size-[22px]" fill="currentColor" strokeWidth={0} />
              )
            }
            className="size-[42px] flex-none rounded-xl text-paper hover:bg-white/10 hover:text-paper"
            onClick={togglePlay}
          />
          <div
            ref={scrub}
            className="relative h-[42px] flex-1 cursor-pointer touch-none"
            onPointerDown={(event) => {
              scrubbing.current = true;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              setSelectedId(null);
              seekToPointer(event);
            }}
            onPointerMove={(event) => {
              if (scrubbing.current) seekToPointer(event);
            }}
            onPointerUp={() => {
              scrubbing.current = false;
            }}
          >
            <div className="absolute inset-x-0 top-1/2 -mt-0.5 h-1 rounded-xs bg-paper/22">
              <i className="absolute inset-y-0 left-0 rounded-xs bg-paper" style={{ width: `${progress}%` }} />
              {inPoint !== null ? (
                <i
                  className="absolute -inset-y-1 rounded-sm bg-brand/60 shadow-[0_0_0_1.5px_#7e6df0]"
                  style={{
                    left: `${percentOf(inPoint)}%`,
                    width: `${Math.max(0.8, percentOf((outPoint ?? inPoint) - inPoint))}%`,
                  }}
                />
              ) : null}
            </div>
            <div className="pointer-events-none absolute inset-0">
              {duration
                ? comments.map((marked) => (
                    <i
                      key={marked.id}
                      className={cn(
                        "absolute top-1/2",
                        marked.out != null ? "-mt-[11px] h-1 rounded-xs" : "-mt-3 -ml-[3.5px] size-[7px] rounded-full",
                      )}
                      style={{
                        left: `${percentOf(marked.t)}%`,
                        ...(marked.out != null ? { width: `${Math.max(1, percentOf(marked.out - marked.t))}%` } : {}),
                        background: marked.color || "#fff",
                      }}
                    />
                  ))
                : null}
            </div>
            <b
              className="pointer-events-none absolute top-1/2 -mt-[9px] -ml-[9px] size-[18px] rounded-full bg-white shadow-[0_1px_5px_rgba(0,0,0,0.45)]"
              style={{ left: `${progress}%` }}
            />
          </div>
          <span className="min-w-[82px] text-right text-xs font-medium whitespace-nowrap text-paper/85">
            {minutesSeconds(currentTime)} / {minutesSeconds(duration)}
          </span>
        </div>
        <div className="flex flex-none items-center gap-2 border-b border-line bg-white px-3 py-2">
          <Button
            variant="outline"
            className={TOOL}
            aria-pressed={tool === "rect"}
            onClick={() => chooseTool(tool === "rect" ? null : "rect")}
          >
            <RectangleHorizontal strokeWidth={2} aria-hidden="true" />
            <span>Rectángulo</span>
          </Button>
          <Button
            variant="outline"
            className={TOOL}
            aria-pressed={tool === "ellipse"}
            onClick={() => chooseTool(tool === "ellipse" ? null : "ellipse")}
          >
            <Circle strokeWidth={2} aria-hidden="true" />
            <span>Círculo</span>
          </Button>
          <div className="flex flex-none gap-[9px] px-1">
            {DRAW_COLORS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={cn(
                  "size-8 flex-none rounded-full border-3 border-white shadow-[0_0_0_1px_var(--line)] active:scale-95",
                  color === option.value && "shadow-[0_0_0_2.5px_var(--ink)]",
                )}
                style={{ background: option.value }}
                aria-label={option.name}
                aria-pressed={color === option.value}
                onClick={() => {
                  setColor(option.value);
                  savePreference(STORAGE_KEYS.drawColor, option.value);
                  if (!tool) chooseTool("rect");
                }}
              />
            ))}
          </div>
          <Button
            variant="outline"
            className={cn(INK_BUTTON, "h-[50px] min-w-0 flex-1 rounded-[13px] [&_svg]:size-6")}
            onClick={undo}
          >
            <Undo2 strokeWidth={2.3} aria-hidden="true" />
            Atrás
          </Button>
        </div>
        <div className="flex flex-none flex-col gap-2 px-3 pt-2 pb-1.5">
          <div className="flex items-center gap-2">
            <Button variant="outline" className={IN_OUT} data-set={inPoint !== null ? "" : undefined} onClick={markIn}>
              Entrada
            </Button>
            <Button
              variant="outline"
              className={IN_OUT}
              data-set={outPoint !== null ? "" : undefined}
              onClick={markOut}
            >
              Salida
            </Button>
            <span className="min-w-0 flex-1 truncate text-right text-xs font-medium text-ink-soft">
              {inPoint === null
                ? ""
                : outPoint !== null
                  ? `${timecode(inPoint, fps)} → ${timecode(outPoint, fps)}`
                  : `desde ${timecode(inPoint, fps)}`}
            </span>
            {inPoint !== null ? (
              <Button
                variant="ghost"
                size="sm"
                className="flex-none px-1 text-[13px] font-semibold text-brand hover:bg-transparent"
                onClick={() => {
                  setInPoint(null);
                  setOutPoint(null);
                }}
              >
                Quitar
              </Button>
            ) : null}
          </div>
          <div className="relative">
            <AutoGrowTextarea
              aria-label="Comentario"
              placeholder="Escribí o tocá el micrófono y hablá"
              enterKeyHint="done"
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              className="block h-[52px] max-h-[52px] min-h-[52px] w-full rounded-[14px] py-[9px] pr-14 pl-[13px] text-base leading-[1.35] select-text"
            />
            <IconButton
              label="Dictar"
              noTooltip
              aria-pressed={dictation.recording}
              icon={<Mic className="size-5" strokeWidth={2} />}
              className={cn(
                "absolute top-[5px] right-[5px] size-[42px] rounded-[11px] bg-ink text-paper hover:bg-ink/90 hover:text-paper",
                dictation.recording && "animate-glow bg-record hover:bg-record",
              )}
              onClick={() => void dictation.toggle()}
            />
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className={cn(
                VERDICT,
                verdict === "good" &&
                  "border-status-approved bg-status-approved-soft text-status-approved-foreground hover:border-status-approved hover:bg-status-approved-soft",
              )}
              aria-pressed={verdict === "good"}
              onClick={() => setVerdict((current) => (current === "good" ? null : "good"))}
            >
              ✓ Bien
            </Button>
            <Button
              variant="outline"
              className={cn(
                VERDICT,
                verdict === "bad" &&
                  "border-status-rejected bg-status-rejected-soft text-status-rejected-foreground hover:border-status-rejected hover:bg-status-rejected-soft",
              )}
              aria-pressed={verdict === "bad"}
              onClick={() => setVerdict((current) => (current === "bad" ? null : "bad"))}
            >
              ✗ Mal
            </Button>
            <Button
              variant="outline"
              className={cn(
                INK_BUTTON,
                "h-[46px] flex-2 gap-[5px] rounded-[13px] text-[15px] whitespace-nowrap disabled:opacity-40",
              )}
              disabled={postComment.isPending || !meta.isSuccess}
              onClick={() => void sendComment()}
            >
              Comentar en <span className="text-[12.5px] opacity-75">{timecode(commentPoint, fps)}</span>
            </Button>
          </div>
        </div>
      </div>
      <div className="pt-1" style={{ paddingBottom: `calc(28px + ${BOTTOM_SAFE_AREA})` }}>
        <p className="mx-4 mt-[22px] mb-[7px] text-[11.5px] font-medium text-ink-mute">
          Skill que aprende de tus comentarios
        </p>
        <SelectField
          aria-label="Skill que aprende de tus comentarios"
          value={loadedMeta?.skill ?? ""}
          disabled={!meta.isSuccess}
          options={[
            { value: "", label: "Sin elegir" },
            ...skillOptions.map((skill) => ({ value: skill.value, label: skill.name })),
          ]}
          onValueChange={(value) => void changeSkill(value)}
          className="mx-4 w-[calc(100%-32px)] [&>select]:h-[50px] [&>select]:w-full [&>select]:rounded-[14px] [&>select]:text-base"
        />
        <p className="mx-4 mt-2 text-[13px] leading-[1.4] text-ink-mute">
          Claude anota lo que comentás en esa skill: qué, cuándo, si está bien o mal y por qué.
        </p>
        <p className="mx-4 mt-[22px] mb-[7px] text-[11.5px] font-medium text-ink-mute">Este video</p>
        <div className="border-y border-line-soft">
          <ActionRow
            title="Copiar link"
            detail="Para mandarlo por WhatsApp o mail"
            onClick={() => void copyAndSay(videoLink(id), ui, "Link copiado")}
          />
          <ActionRow
            title="Descargar video"
            detail="Va a Fotos, en la misma calidad que en la compu"
            onClick={() => ui.download([{ vid: id, title: loadedMeta?.title ?? "Video" }])}
          />
        </div>
        <p className="mx-4 mt-2 text-[13px] leading-[1.4] text-ink-mute">{info}</p>
      </div>
      {drawerOpen ? (
        <CommentsDrawer
          comments={comments}
          selectedId={selectedId}
          fps={fps}
          onPick={pickComment}
          onClose={() => setDrawerOpen(false)}
        />
      ) : null}
      {meta.isPending ? (
        <span className="sr-only" role="status">
          Abriendo el video…
        </span>
      ) : null}
    </section>
  );
}

/** One action of «Este video»: a row with its name in violet and what it does under it. */
function ActionRow({ title, detail, onClick }: { title: string; detail: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      className="relative block h-auto w-full rounded-none px-4 py-3 text-left font-normal whitespace-normal hover:bg-ink/4 not-first:before:absolute not-first:before:inset-x-0 not-first:before:top-0 not-first:before:left-4 not-first:before:h-px not-first:before:bg-line-soft"
      onClick={onClick}
    >
      <b className="block text-[15.5px] font-semibold text-brand">{title}</b>
      <small className="block text-[12.5px] text-ink-mute">{detail}</small>
    </Button>
  );
}
