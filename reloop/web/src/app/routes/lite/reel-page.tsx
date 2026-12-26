/**
 * Reviewing a video on the phone (`/lite/v/<id>`), everything on one iPhone screen: the vertical reel with its
 * controls, the drawing tools (rectangle, circle, red and green, «Atrás»), the comment with its in and out points,
 * text or voice and its verdict, the status (locked while «Claude atento» has the video) and the comments drawer.
 * Scrolling down: the skill that learns from the comments, copy the link and download to Photos.
 */
import { ThemeToggle } from "../../components/theme-toggle.tsx";
import { ApiError } from "../../api/api-client.ts";
import { VideoUnavailable } from "../../components/video-unavailable.tsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AudioLines,
  ChartNoAxesCombined,
  Layers3,
  Link,
  Download,
  type LucideIcon,
  Circle,
  Menu,
  Mic,
  Pause,
  Play,
  RectangleHorizontal,
  Undo2,
  ChevronDown,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "cn";
import type { CommentSent } from "../../../server/routes/review.ts";
import { busyVideoIds, statusLockedText } from "../../../comun/attentive-status.ts";
import { Badge } from "../../../ui/badge.tsx";
import { Button, IconButton, buttonVariants } from "../../../ui/button.tsx";
import { AutoGrowTextarea, SelectField } from "../../../ui/fields.tsx";
import { StatusDot } from "../../../ui/status.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { videoLink } from "../../lib/share.ts";
import { useDictation } from "../../lib/use-dictation.ts";
import { BackButton } from "./back-button.tsx";
import { CompareButton } from "../compare/compare-button.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { RelatedPieces } from "../production/related-pieces.tsx";
import { OutcomeDialog } from "../../components/outcomes/outcome-dialog.tsx";
import { CommentsDrawer } from "./comments-drawer.tsx";
import { PausesDrawer } from "./pauses-drawer.tsx";
import { useWaitingPauses } from "../../components/pause-review.tsx";
import { BOTTOM_SAFE_AREA, TOP_BAR, TOP_BAR_TITLE } from "./lite-classes.ts";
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
  const fromServer = (window as unknown as { RELOOP_OWNER?: string }).RELOOP_OWNER;
  return readPreference(STORAGE_KEYS.name) || fromServer || "Vos";
}

function savedColor(): string {
  const saved = readPreference(STORAGE_KEYS.drawColor);
  return DRAW_COLORS.some((color) => color.value === saved) ? saved! : DRAW_COLORS[0].value;
}

/**
 * «✓ Bien» pressed. ReUI's button has no `success` variant, so it takes the same soft fill its `destructive` variant
 * gives «✗ Mal», with the `success` token (approved, as the review statuses).
 */
const VERDICT_GOOD_PRESSED = "bg-success/10 text-success-foreground hover:bg-success/20";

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

  const loadedMeta: VideoMeta | undefined = meta.data;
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
  const [resultsOpen, setResultsOpen] = useState(false);
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [pausesOpen, setPausesOpen] = useState(false);
  const waitingPauses = useWaitingPauses(id, !!loadedMeta?.hasPauses);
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
      // Strict Mode restarts effects on the same mounted element. Releasing its source
      // there would leave the review (and the position copied into Compare) empty.
      if (!player.isConnected) {
        if (!player.paused) player.pause();
        player.removeAttribute("src");
        player.load?.();
      }
    };
  }, [meta.isSuccess]);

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

  if (meta.error instanceof ApiError && meta.error.status === 404)
    return <VideoUnavailable lite retry={() => void meta.refetch()} />;

  return (
    <section>
      {/* the fold: video and controls in exactly one phone screen, following Safari's bars (dvh) */}
      <div
        className="flex h-dvh flex-col pt-[env(safe-area-inset-top,0px)]"
        style={{ paddingBottom: BOTTOM_SAFE_AREA }}
      >
        <header className={cn(TOP_BAR, "max-[24rem]:gap-0")}>
          <BackButton fallback="/lite" />
          <h1 className={TOP_BAR_TITLE}>{loadedMeta?.title || (meta.isSuccess ? "Video" : "")}</h1>
          {/* the status shows its dot and name with the look of ReUI's outline button; the phone's own select (its
              wheel) lies invisible over it and takes the tap */}
          <label
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "relative flex-none max-[24rem]:gap-0.5 max-[24rem]:px-1 max-[24rem]:text-xs",
              statusLocked && "opacity-50",
            )}
            title={statusLocked ? statusLockedText(1, 1) : ""}
            onClick={() => {
              if (statusLocked) ui.toast(statusLockedText(1, 1));
            }}
          >
            <StatusDot tone={STATUSES[shownStatus].tone} />
            <span>{STATUSES[shownStatus].label}</span>
            <ChevronDown className="text-muted-foreground" aria-hidden="true" />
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
          <CompareButton baseId={id} player={() => video.current} lite />
          {waitingPauses != null ? (
            <IconButton
              label={waitingPauses ? `Pausas (${waitingPauses} para decidir)` : "Pausas"}
              size="icon-lg"
              className="relative flex-none"
              icon={
                <>
                  <AudioLines />
                  {waitingPauses ? (
                    <Badge size="sm" radius="full" variant="warning" className="absolute -top-0.5 -right-0.5">
                      {waitingPauses}
                    </Badge>
                  ) : null}
                </>
              }
              onClick={() => setPausesOpen(true)}
            />
          ) : null}
          <IconButton
            label={comments.length ? `Comentarios (${comments.length})` : "Comentarios"}
            size="icon-lg"
            className="relative flex-none"
            icon={
              <>
                <Menu />
                {comments.length ? (
                  <Badge size="sm" radius="full" className="absolute -top-0.5 -right-0.5">
                    {comments.length}
                  </Badge>
                ) : null}
              </>
            }
            onClick={() => setDrawerOpen(true)}
          />
          <ThemeToggle />
        </header>
        {meta.isError ? (
          <div className="px-4">
            <ApiErrorNotice title="No se pudo abrir el video." error={meta.error} onRetry={() => void meta.refetch()} />
          </div>
        ) : null}
        {/* the dark stage behind the video: ReUI's dark tokens (`.dark`), also on its player bar below */}
        <div
          ref={stage}
          className="dark relative min-h-[120px] flex-auto overflow-hidden bg-background text-foreground"
          onClick={(event) => {
            if (!tool && !(event.target as Element).closest("button")) togglePlay();
          }}
        >
          <video
            ref={video}
            className="absolute inset-0 size-full bg-background object-contain"
            playsInline
            webkit-playsinline=""
            preload="metadata"
            poster={loadedMeta ? `/thumb/${id}` : undefined}
            src={loadedMeta ? `/raw/${id}` : undefined}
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
              // the round camera of the recording, as the computer's review draws it, ringed in the stage's text color
              className="absolute aspect-square overflow-hidden rounded-full bg-background ring-3 ring-foreground/90"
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
              variant="secondary"
              size="icon-lg"
              icon={<Play fill="currentColor" strokeWidth={0} />}
              className="absolute top-1/2 left-1/2 -translate-1/2"
              onClick={togglePlay}
            />
          ) : null}
          {videoFailed ? (
            <p className="absolute inset-x-3 bottom-3 rounded-lg bg-popover/90 px-3 py-2 text-center text-[13px] text-popover-foreground">
              Este video no se puede ver en el celu. Abrilo en la compu.
            </p>
          ) : null}
        </div>
        <div className="dark flex h-12 flex-none items-center gap-2.5 bg-background pr-3 pl-1 text-foreground">
          <IconButton
            label="Reproducir o pausar"
            size="icon-lg"
            icon={paused ? <Play fill="currentColor" strokeWidth={0} /> : <Pause fill="currentColor" strokeWidth={0} />}
            className="flex-none"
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
            {/* the track as ReUI's slider draws it (`bg-muted`, `bg-primary`, a round thumb ringed in `ring`), with the
                comment's in and out and the comments' marks over it */}
            <div className="absolute inset-x-0 top-1/2 -mt-0.5 h-1 rounded-full bg-muted">
              <i className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${progress}%` }} />
              {inPoint !== null ? (
                <i
                  className="absolute -inset-y-1 rounded-sm bg-primary/40 ring-[1.5px] ring-primary"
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
                        // the comment's own color (data saved with it); without one, the stage's text color
                        background: marked.color || "var(--foreground)",
                      }}
                    />
                  ))
                : null}
            </div>
            <b
              className="pointer-events-none absolute top-1/2 -mt-2 -ml-2 size-4 rounded-full border border-ring bg-foreground shadow-sm"
              style={{ left: `${progress}%` }}
            />
          </div>
          <span className="min-w-[82px] text-right text-xs font-medium whitespace-nowrap text-muted-foreground">
            {minutesSeconds(currentTime)} / {minutesSeconds(duration)}
          </span>
        </div>
        <div className="flex flex-none items-center gap-2 border-b px-3 py-2">
          {/* the two shapes as icons (named for screen readers), so the row fits a 360 px phone with «Atrás» */}
          <IconButton
            label="Rectángulo"
            variant={tool === "rect" ? "default" : "outline"}
            size="icon-lg"
            icon={<RectangleHorizontal />}
            className="flex-none"
            aria-pressed={tool === "rect"}
            onClick={() => chooseTool(tool === "rect" ? null : "rect")}
          />
          <IconButton
            label="Círculo"
            variant={tool === "ellipse" ? "default" : "outline"}
            size="icon-lg"
            icon={<Circle />}
            className="flex-none"
            aria-pressed={tool === "ellipse"}
            onClick={() => chooseTool(tool === "ellipse" ? null : "ellipse")}
          />
          <div className="flex flex-none gap-2 px-1">
            {DRAW_COLORS.map((option) => (
              <Tooltip key={option.value} label={option.name}>
                <button
                  type="button"
                  // a swatch of the drawing's color (data: it is saved with the comment), ringed like ReUI's focus
                  className={cn(
                    "size-7 flex-none rounded-full ring-1 ring-border ring-offset-2 ring-offset-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95",
                    color === option.value && "ring-2 ring-foreground",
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
              </Tooltip>
            ))}
          </div>
          <Button variant="outline" size="lg" className="min-w-0 flex-1" onClick={undo}>
            <Undo2 aria-hidden="true" />
            Atrás
          </Button>
        </div>
        <div className="flex flex-none flex-col gap-2 px-3 pt-2 pb-1.5">
          <div className="flex items-center gap-2">
            {/* Entrada and Salida turn violet and glow once they are set */}
            <Button
              variant={inPoint !== null ? "default" : "outline"}
              size="sm"
              className="flex-none data-set:animate-glow"
              data-set={inPoint !== null ? "" : undefined}
              onClick={markIn}
            >
              Entrada
            </Button>
            <Button
              variant={outPoint !== null ? "default" : "outline"}
              size="sm"
              className="flex-none data-set:animate-glow"
              data-set={outPoint !== null ? "" : undefined}
              onClick={markOut}
            >
              Salida
            </Button>
            <span className="min-w-0 flex-1 truncate text-right text-xs font-medium text-muted-foreground">
              {inPoint === null
                ? ""
                : outPoint !== null
                  ? `${timecode(inPoint, fps)} → ${timecode(outPoint, fps)}`
                  : `desde ${timecode(inPoint, fps)}`}
            </span>
            {inPoint !== null ? (
              <Button
                variant="link"
                size="sm"
                className="flex-none"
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
              placeholder="Tu comentario…"
              enterKeyHint="done"
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              // a fixed height so the fold keeps fitting one phone screen; room on the right for the microphone
              className="max-h-[52px] min-h-[52px] pr-12 select-text"
            />
            <IconButton
              label="Dictar"
              aria-pressed={dictation.recording}
              variant={dictation.recording ? "destructive" : "secondary"}
              icon={<Mic />}
              className={cn("absolute top-2.5 right-2.5", dictation.recording && "animate-recording-glow")}
              onClick={() => void dictation.toggle()}
            />
          </div>
          <div className="flex gap-2">
            <Button
              variant={verdict === "good" ? "secondary" : "outline"}
              size="lg"
              className={cn("min-w-0 flex-1", verdict === "good" && VERDICT_GOOD_PRESSED)}
              aria-pressed={verdict === "good"}
              onClick={() => setVerdict((current) => (current === "good" ? null : "good"))}
            >
              ✓ Bien
            </Button>
            <Button
              variant={verdict === "bad" ? "destructive" : "outline"}
              size="lg"
              className="min-w-0 flex-1"
              aria-pressed={verdict === "bad"}
              onClick={() => setVerdict((current) => (current === "bad" ? null : "bad"))}
            >
              ✗ Mal
            </Button>
            <Button
              size="lg"
              className="flex-2"
              disabled={postComment.isPending || !meta.isSuccess}
              onClick={() => void sendComment()}
            >
              Comentar en <span className="opacity-75">{minutesSeconds(commentPoint)}</span>
            </Button>
          </div>
        </div>
      </div>
      <div className="pt-1" style={{ paddingBottom: `calc(28px + ${BOTTOM_SAFE_AREA})` }}>
        <p className="mx-4 mt-[22px] mb-[7px] text-[11.5px] font-medium text-muted-foreground">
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
          className="mx-4 w-[calc(100%-2rem)]"
        />
        <p className="mx-4 mt-2 text-[13px] leading-[1.4] text-muted-foreground">
          Claude anota lo que comentás en esa skill: qué, cuándo, si está bien o mal y por qué.
        </p>
        <p className="mx-4 mt-[22px] mb-[7px] text-[11.5px] font-medium text-muted-foreground">Este video</p>
        <div className="flex flex-col gap-0.5 px-2">
          {hasLocalWorkspace() ? (
            <ActionRow
              icon={Layers3}
              title="Lo relacionado"
              detail="El guion, las tomas y las otras versiones"
              onClick={() => {
                pause();
                setRelatedOpen(true);
              }}
            />
          ) : null}
          <ActionRow
            icon={ChartNoAxesCombined}
            title="Resultados"
            detail="Subí una captura y compará con otros videos"
            onClick={() => {
              pause();
              setResultsOpen(true);
            }}
          />
          <ActionRow
            icon={Link}
            title="Copiar link"
            detail="Para mandarlo por WhatsApp o mail"
            onClick={() => void copyAndSay(videoLink(id), ui, "Link copiado")}
          />
          <ActionRow
            icon={Download}
            title="Descargar video"
            detail="Va a Fotos, en la misma calidad que en la compu"
            onClick={() => ui.download([{ vid: id, title: loadedMeta?.title ?? "Video" }])}
          />
        </div>
        <p className="mx-4 mt-2 text-[13px] leading-[1.4] text-muted-foreground">{info}</p>
      </div>
      {relatedOpen ? <RelatedPieces resource={"video:" + id} lite close={() => setRelatedOpen(false)} /> : null}
      {resultsOpen ? <OutcomeDialog lite key={id} vid={id} close={() => setResultsOpen(false)} /> : null}
      {drawerOpen ? (
        <CommentsDrawer
          vid={id}
          title={loadedMeta?.title ?? ""}
          comments={comments}
          selectedId={selectedId}
          fps={fps}
          onPick={pickComment}
          onClose={() => setDrawerOpen(false)}
        />
      ) : null}
      {pausesOpen ? (
        <PausesDrawer
          vid={id}
          onListen={(from) => {
            setPausesOpen(false);
            seek(from);
            video.current
              ?.play()
              .catch((playError: unknown) => console.warn("lite:reel la pausa no arrancó", playError));
          }}
          onClose={() => setPausesOpen(false)}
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

/** One action of «Este video»: a row (ReUI's ghost button, tall enough for two lines) with its name in violet and what
 * it does under it. */
function ActionRow({
  icon: Icon,
  title,
  detail,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      className="h-auto w-full flex-col items-start gap-0.5 py-2.5 text-left font-normal whitespace-normal"
      onClick={onClick}
    >
      <b className="flex items-center gap-2 text-[15.5px] font-semibold text-primary">
        <Icon aria-hidden="true" />
        {title}
      </b>
      <small className="text-[12.5px] text-muted-foreground">{detail}</small>
    </Button>
  );
}
