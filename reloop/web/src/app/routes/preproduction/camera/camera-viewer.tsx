/**
 * «Movimiento de cámara»: a simulation of how to record each shot of the script (Guido records alone, with the phone).
 * It opens from the camera next to each phrase with shots, on its first one, and goes on to the others. It is a
 * suggestion (the person records it as they like) and the only place with the detail of each shot. Two views in step:
 * «Cómo lo grabás» (the room from outside, with the painted mannequin, the phone on its tripod or in a hand, its pyramid
 * of view and its path) and «Lo que se ve» (from the phone, 9:16, with the zoom of the edit and the fragment said). Side by side on the computer; on the phone, one at a time with a switch. Under
 * them: the line with the fragment marked, the instruction in Spanish and the controls (play, pause, previous and
 * next shot; space and the arrows too).
 *
 * The 3D loads only when the viewer opens (`load-camera-stage.ts`): the room (`room/room-stage.ts`: each shot's place
 * made in Blender with its light baked, its furniture where the engine puts it, the room's life), with the places its
 * shots use. Today's wire set (`camera-stage.ts`) is its safety net, with a short notice: when a place does not load,
 * and when this computer cannot draw the room fast enough even at its lowest quality. Without WebGL, the viewer says
 * so and still shows each shot's instruction. With reduced motion it does not play by itself and the room does not
 * move by itself. Closing it frees the renderers, the scene and the animation loop.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { IconButton } from "../../../../ui/button.tsx";
import { Dialog } from "../../../../ui/dialog.tsx";
import { Kbd, Spinner } from "../../../../ui/feedback.tsx";
import { Slider } from "../../../../ui/fields.tsx";
import { Notice } from "../../../../ui/notice.tsx";
import { SegmentedControl } from "../../../../ui/tabs.tsx";
import { REDUCED_MOTION_QUERY, mediaMatches } from "../../video/model/media-query.ts";
import type { CameraStage } from "./camera-stage.ts";
import { cameraSteps, highlightFragment, stepOf, type CameraLine } from "./camera-steps.ts";
import { loadCameraStage } from "./load-camera-stage.ts";
import { MannequinModelError } from "./mannequin-model-error.ts";
import { placeOf, propsOfPlan } from "./room/room-places.ts";
import { poseAt } from "./shot-plan.ts";
import { shotDetails, shotInstruction } from "./shot-words.ts";
import { createShotPlayer } from "./shot-player.ts";
import { useReelFrame } from "./use-reel-frame.ts";
import { hasWebGL } from "./webgl-support.ts";

type ViewName = "set" | "phone";
const VIEW_OPTIONS = [
  { value: "set", label: "Cómo lo grabás" },
  { value: "phone", label: "Lo que se ve" },
] as const;
/** The longest frame the clock takes (a tab in the background comes back without a jump). */
const LONGEST_FRAME_SECONDS = 0.1;
/** The bar moves in steps of this share of the shot while it plays (fewer renders than one per frame). */
const PROGRESS_STEP = 0.01;
/** What the viewer says while it shows a fast move slowly (`viewer-time.ts`). */
const SLOW_MOTION_NOTICE = "En cámara lenta para que veas cómo se hace: al grabar, este giro es rápido.";
/** How far the bar goes per arrow key, in seconds (and what dragging snaps to). */
const SCRUB_STEP_SECONDS = 0.25;

/**
 * The counter next to the bar, in whole seconds: «2 / 5 s». At the end it says the total, even when the shot ends in
 * the middle of a second.
 *
 * @param time where the bar is.
 * @param total how long the bar is.
 * @returns the counter's text.
 */
function wholeSecondsCounter(time: number, total: number): string {
  const whole = Math.round(total);
  const current = time >= total - 0.05 ? whole : Math.min(Math.floor(time), whole);
  return `${current} / ${whole} s`;
}

/** Seconds as the bar says them: «2,1». */
const secondsText = (seconds: number) =>
  seconds.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** How smeared the result looks at the peak of a whip, in pixels: light, so the turn reads in slow motion. */
const WHIP_BLUR_PIXELS = 3;
/** What the viewer says when this computer cannot draw the room fast enough: the wire set takes over. */
const SLOW_ROOM_NOTICE = "Esta compu va lenta con la habitación: va el set de siempre.";
/** The label above each view (on the phone the switch above already says which view it is). */
const CAPTION = "mb-1.5 text-xs font-medium text-muted-foreground max-md:sr-only";
const ZOOMS_IN_THE_EDIT = new Set(["acercamiento", "alejamiento"]);

/**
 * Whether the 3D is starting, drawing, could not start or draw (WebGL or Three.js), or started without the mannequin's
 * model (with why, for the person; the console gets the details).
 */
type StageStatus = { kind: "loading" } | { kind: "ready" } | { kind: "failed" } | { kind: "no-model"; reason: string };

/**
 * The viewer.
 *
 * @param props the script's title, its lines as the page has them (with their shots), the speaking pace, the phrase
 *   to open at (the button next to it) and how to close it.
 * @returns the dialog.
 */
export function CameraViewer({
  title,
  lines,
  wordsPerSecond,
  startLine,
  onClose,
}: {
  title: string;
  lines: readonly CameraLine[];
  wordsPerSecond: number;
  startLine: string;
  onClose: () => void;
}) {
  const [steps] = useState(() => cameraSteps(lines, wordsPerSecond));
  const [player] = useState(() =>
    createShotPlayer({
      durations: steps.map((step) => step.timeline.seconds),
      start: stepOf(steps, startLine),
      playing: !mediaMatches(REDUCED_MOTION_QUERY),
    }),
  );
  const view = useSyncExternalStore(player.subscribe, player.view, player.view);
  const [webgl] = useState(hasWebGL);
  const [stageStatus, setStageStatus] = useState<StageStatus>({ kind: "loading" });
  /** The places the shots use: they load with the 3D, all at once (changing shot never waits for one). */
  const [places] = useState(() => [...new Set(steps.map((step) => placeOf(step.plan)))]);
  /** The realistic props the shots use (the alarm clock): they load with the 3D too, only when some shot has them. */
  const [props] = useState(() => [...new Set(steps.flatMap((step) => propsOfPlan(step.plan)))]);
  /** Today's wire set instead of the room (this computer is too slow for it), and the notice that says why. */
  const [wireSet, setWireSet] = useState(false);
  const [stageNotice, setStageNotice] = useState("");
  const [shownView, setShownView] = useState<ViewName>("set");
  /** The viewer's seconds into the shot (slower where the phone moves too fast), as the bar shows them. */
  const [shownTime, setShownTime] = useState(0);
  const setCanvas = useRef<HTMLCanvasElement>(null);
  const phoneCanvas = useRef<HTMLCanvasElement>(null);
  const lensCover = useRef<HTMLDivElement>(null);
  const [viewsRow, setViewsRow] = useState<HTMLDivElement | null>(null);
  const frame = useReelFrame(viewsRow);

  // the animation loop: the player's clock, the progress bar and, once the 3D is up, both views
  useEffect(() => {
    let animation = 0;
    let previous = performance.now();
    let stage: CameraStage | null = null;
    let shownStep = -1;
    let shownProgress = -1;
    let closed = false;
    const draw = (now: number) => {
      player.tick(Math.min(LONGEST_FRAME_SECONDS, Math.max(0, (now - previous) / 1000)));
      previous = now;
      const { step: index, time } = player.state();
      const step = steps[index];
      if (step) {
        const share = step.timeline.seconds ? time / step.timeline.seconds : 0;
        if (
          Math.abs(share - shownProgress) >= PROGRESS_STEP ||
          (share !== shownProgress && (share === 0 || share === 1))
        ) {
          shownProgress = share;
          setShownTime(time);
        }
        if (stage) {
          try {
            if (index !== shownStep) {
              stage.showShot(step.plan);
              shownStep = index;
            }
            const pose = poseAt(step.plan, step.timeline.shotTimeAt(time));
            stage.render(pose);
            if (lensCover.current) lensCover.current.style.opacity = String(pose.lensCover);
            if (phoneCanvas.current)
              phoneCanvas.current.style.filter =
                pose.blur > 0.02 ? `blur(${(pose.blur * WHIP_BLUR_PIXELS).toFixed(1)}px)` : "";
          } catch (drawError) {
            console.error(`camera-viewer:draw no se pudo dibujar la toma ${index + 1} (${step.label})`, drawError);
            stage.dispose();
            stage = null;
            setStageStatus({ kind: "failed" });
          }
        }
      }
      animation = requestAnimationFrame(draw);
    };
    animation = requestAnimationFrame(draw);
    if (webgl)
      loadCameraStage(places, document.baseURI, props)
        .then((loaded) => {
          const set = setCanvas.current;
          const phone = phoneCanvas.current;
          if (closed || !set || !phone) return;
          const palette = loaded.paletteFrom(set);
          if (loaded.kind === "room" && !wireSet)
            stage = loaded.createRoomStage({ set, phone }, palette, loaded.models, {
              motion: !mediaMatches(REDUCED_MOTION_QUERY),
              onTooSlow: (tier) => {
                // a deliberate net: the room is too slow here even at its lowest quality, today's set needs far less
                console.warn(
                  `camera-viewer:onTooSlow la habitación no llega a 20 cuadros por segundo en esta compu ni en calidad ${tier}: vuelve el set de siempre`,
                );
                if (closed) return;
                setStageNotice(SLOW_ROOM_NOTICE);
                setWireSet(true);
              },
            });
          else {
            stage = loaded.createCameraStage({ set, phone }, palette, loaded.mannequinModel);
            if (loaded.kind === "set") setStageNotice(loaded.notice);
          }
          setStageStatus({ kind: "ready" });
        })
        .catch((stageError: unknown) => {
          if (stageError instanceof MannequinModelError) {
            console.error(`camera-viewer:start no se pudo cargar el maniquí: ${stageError.message}`, stageError);
            if (!closed) setStageStatus({ kind: "no-model", reason: stageError.userMessage });
            return;
          }
          console.error("camera-viewer:start no arrancó el 3D del visor de cámara (Three.js o WebGL)", stageError);
          if (!closed) setStageStatus({ kind: "failed" });
        });
    return () => {
      closed = true;
      cancelAnimationFrame(animation);
      stage?.dispose();
      stage = null;
    };
  }, [player, steps, webgl, places, props, wireSet]);

  const step = steps[view.step];
  if (!step) return null;
  const showsThreeD = webgl && (stageStatus.kind === "loading" || stageStatus.kind === "ready");
  const marked = step.said === step.lineText ? null : highlightFragment(step.lineText, step.said);
  const details = shotDetails(step.plan.shot);
  const seconds = step.timeline.seconds;
  const barTime = Math.min(shownTime, seconds);
  // a fast move (the whip): from the pause before it to the pause after, the viewer goes slowly and says why
  const inSlowMotion = step.timeline.slowed.some((stretch) => barTime >= stretch.start && barTime <= stretch.end);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    // the view switch moves with the arrows by itself, and the shot's bar with the arrows (the space bar still plays)
    const ownKeys = (event.target as HTMLElement).closest("[data-own-keys]")?.getAttribute("data-own-keys");
    if (ownKeys !== undefined && ownKeys !== null && (ownKeys !== "arrows" || event.key !== " ")) return;
    if (event.key === " ") {
      event.preventDefault();
      player.toggle();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      player.next();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      player.previous();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Movimiento de cámara"
      eyebrow={title}
      description="Es una sugerencia: grabalo como te quede más cómodo."
      size="full"
      onKeyDown={onKeyDown}
      // the focus goes to the dialog itself, not to its first button: its keys work and no tooltip covers the view
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.target as HTMLElement | null)?.focus();
      }}
    >
      <div
        className={cn(
          "grid min-h-0 gap-3",
          // without the 3D there are no views to give the room to: the shot goes right under the notice
          showsThreeD ? "grid-rows-[auto_minmax(0,1fr)_auto] md:grid-rows-[minmax(0,1fr)_auto]" : "content-start",
        )}
      >
        {showsThreeD ? (
          <div className="md:hidden" data-own-keys="">
            <SegmentedControl
              options={VIEW_OPTIONS}
              value={shownView}
              onValueChange={setShownView}
              label="Qué vista mostrar"
              fill
            />
          </div>
        ) : null}
        <div ref={setViewsRow} className="flex min-h-0 gap-4">
          {showsThreeD ? (
            <>
              <figure
                className={cn(
                  "relative m-0 flex min-h-0 min-w-0 flex-1 flex-col",
                  shownView !== "set" && "max-md:hidden",
                )}
              >
                <figcaption className={CAPTION}>Cómo lo grabás</figcaption>
                <canvas
                  key={wireSet ? "wire" : "room"}
                  ref={setCanvas}
                  className="block min-h-0 w-full flex-1 touch-none"
                  aria-label="El set desde afuera: tocá y arrastrá para girarlo"
                />
                {stageStatus.kind === "loading" ? (
                  <span className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-2">
                      <Spinner /> Armando el set…
                    </span>
                  </span>
                ) : null}
              </figure>
              <figure
                className={cn(
                  "m-0 flex min-h-0 flex-col items-center max-md:flex-1",
                  shownView !== "phone" && "max-md:hidden",
                )}
              >
                <figcaption className={CAPTION}>Lo que se ve</figcaption>
                {/* the reel's frame: the image itself, with no surface of its own (a blurred whip does not show a dark edge);
                    the `dark` tokens are for what goes over it, the covered lens and the subtitles */}
                <div
                  className="dark relative overflow-hidden text-foreground"
                  style={{ width: frame.width, height: frame.height }}
                >
                  <canvas
                    key={wireSet ? "wire" : "room"}
                    ref={phoneCanvas}
                    className="block size-full"
                    aria-label="Lo que graba el celu, en vertical"
                  />
                  <div ref={lensCover} className="pointer-events-none absolute inset-0 bg-background opacity-0" />
                  {ZOOMS_IN_THE_EDIT.has(step.plan.shot.movimiento) ? (
                    <span className="absolute top-2 left-2 rounded-sm bg-background/80 px-1.5 py-0.5 text-[11px] font-medium">
                      Zoom en la edición
                    </span>
                  ) : null}
                  <p className="absolute inset-x-3 bottom-[12%] m-0 line-clamp-3 text-center text-[13px] leading-snug font-semibold [-webkit-box-orient:vertical] [text-shadow:0_1px_3px_var(--background)]">
                    {step.said}
                  </p>
                </div>
              </figure>
            </>
          ) : stageStatus.kind === "no-model" ? (
            <Notice tone="error" title="No se pudo cargar el maniquí de la simulación en 3D." className="self-start">
              {stageStatus.reason} Abajo tenés cómo grabar cada toma. Recargá la página para probar de nuevo; si sigue,
              compilá Reloop otra vez (python tools/reloop.py build).
            </Notice>
          ) : (
            <Notice
              title="Este navegador no puede mostrar la simulación en 3D (le falta WebGL)."
              className="self-start"
            >
              Abajo tenés cómo grabar cada toma. En Chrome, Edge o Safari al día se ve también la simulación.
            </Notice>
          )}
        </div>
        <section aria-label="La toma" className="grid gap-2 border-t border-border pt-3">
          {stageNotice ? (
            <p role="status" className="m-0 text-xs text-muted-foreground">
              {stageNotice}
            </p>
          ) : null}
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="m-0 text-xs font-medium text-warning-foreground">{step.label}</p>
            <span className="text-xs text-muted-foreground">
              Toma {view.step + 1} de {steps.length}
            </span>
          </div>
          <p className="m-0 text-[15px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
            {marked ? (
              <>
                {marked.before}
                <mark className="rounded-sm bg-primary/15 px-0.5 text-foreground">{marked.match}</mark>
                {marked.after}
              </>
            ) : (
              step.lineText
            )}
            {/* the line was rewritten since: the fragment of this shot is no longer in it */}
            {!marked && step.said !== step.lineText ? ` (en esta toma: «${step.said}»)` : null}
          </p>
          <p className="m-0 text-base leading-snug font-medium text-foreground">{shotInstruction(step.plan)}</p>
          <dl aria-label="Detalle de la toma" className="m-0 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]">
            {details.map((detail) => (
              <div key={detail.name} className="flex gap-1">
                <dt className="text-muted-foreground">{detail.name}:</dt>
                <dd className="m-0 [overflow-wrap:anywhere]">{detail.value}</dd>
              </div>
            ))}
          </dl>
          {step.timeline.slowed.length ? (
            // its line is there all along the shot (nothing jumps when it appears) and it is read when it changes
            <p aria-live="polite" className="m-0 min-h-5 text-[13px] leading-5 font-medium text-warning-foreground">
              {inSlowMotion ? SLOW_MOTION_NOTICE : ""}
            </p>
          ) : null}
          <div className="flex items-center gap-1.5 pt-1">
            <IconButton
              label="Toma anterior"
              icon={<ChevronLeft />}
              variant="outline"
              onClick={() => player.previous()}
            />
            <IconButton
              label={view.playing ? "Pausar" : "Reproducir"}
              icon={view.playing ? <Pause /> : <Play />}
              variant="default"
              onClick={() => player.toggle()}
            />
            <IconButton
              label="Toma siguiente"
              icon={<ChevronRight />}
              variant="outline"
              disabled={view.step >= steps.length - 1}
              onClick={() => player.next()}
            />
            {/* the shot's bar, like a video's: drag it or tap it to go to an instant; with it focused, the arrows move
                the time (and not the shot) and the space bar still plays */}
            <div className="mx-2 flex min-w-16 flex-1 items-center" data-own-keys="arrows">
              <Slider
                min={0}
                max={seconds}
                step={SCRUB_STEP_SECONDS}
                value={barTime}
                label="Momento de la toma"
                valueText={`${secondsText(barTime)} de ${secondsText(seconds)} s${inSlowMotion ? " · en cámara lenta" : ""}`}
                // a tall row for the finger; the slider takes the touch, so dragging it never scrolls the page
                className="h-8"
                onPointerDown={() => player.holdForScrub(true)}
                onPointerUp={() => player.holdForScrub(false)}
                onPointerCancel={() => player.holdForScrub(false)}
                onValueChange={(instant) => {
                  player.seek(instant);
                  setShownTime(instant);
                }}
              />
            </div>
            {/* the counter, like a video's: whole seconds of what the bar goes through (only for the eyes: the bar's
                value says it to the screen reader without announcing every frame) */}
            <span aria-hidden="true" className="shrink-0 text-xs text-muted-foreground tabular-nums lg:mr-4">
              {wholeSecondsCounter(barTime, seconds)}
            </span>
            <span className="hidden items-center gap-1 text-xs text-muted-foreground lg:inline-flex">
              <Kbd>Espacio</Kbd> reproducir · <Kbd>←</Kbd>
              <Kbd>→</Kbd> otra toma
            </span>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
