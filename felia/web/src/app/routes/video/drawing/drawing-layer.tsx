/**
 * The drawing layer over the video: the drawings and pins of the comments at the current moment, the ones of the
 * comment being written and, with a tool in hand, where the person draws. It covers exactly the video frame (without
 * the black bars), so the 0-1 coordinates land in the same place on any screen.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "cn";
import { DRAWING_FONT, shapeParts, type FrameRect, type ShapePart } from "../model/drawing.ts";
import { initials } from "../model/time.ts";
import { INK_COLOR, colorForName, type DrawShape, type Pin, type VideoComment } from "../model/video-meta.ts";
import { usePlayback, useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";

/** A comment without range shows around its moment, this many seconds each way. */
const MOMENT_WINDOW_SECONDS = 0.35;
/** The edges of a range, with a little slack for the frame the video lands on. */
const RANGE_SLACK_SECONDS = 0.02;
/** The pin's head radius, in px. */
const PIN_RADIUS = 13;

/**
 * Whether a comment shows on the video now: inside its range, near its moment, or selected with the video paused.
 *
 * @param comment the comment.
 * @param seconds the video's moment.
 * @param selectedPaused whether it is the selected comment and the video is paused.
 * @returns whether it shows.
 */
export function isCommentActive(comment: VideoComment, seconds: number, selectedPaused: boolean): boolean {
  if (comment.out != null)
    return seconds >= comment.t - RANGE_SLACK_SECONDS && seconds <= comment.out + RANGE_SLACK_SECONDS;
  return Math.abs(seconds - comment.t) < MOMENT_WINDOW_SECONDS || selectedPaused;
}

/**
 * One SVG element of a shape (the Studio's marks draw with it too).
 *
 * @param props the element's tag, attributes and text.
 * @returns the element.
 */
export function ShapeElement({ part }: { part: ShapePart }) {
  const attributes = svgAttributes(part.attributes);
  switch (part.tag) {
    case "polyline":
      return <polyline {...attributes} />;
    case "rect":
      return <rect {...attributes} />;
    case "ellipse":
      return <ellipse {...attributes} />;
    case "line":
      return <line {...attributes} />;
    case "polygon":
      return <polygon {...attributes} />;
    case "text":
      return <text {...attributes}>{part.text}</text>;
    default:
      return null;
  }
}

/**
 * The shape's attributes as React wants them: `stroke-width` → `strokeWidth` (the model writes SVG's names).
 *
 * @param attributes the attributes with SVG's names.
 * @returns the same attributes with React's names.
 */
function svgAttributes(attributes: ShapePart["attributes"]): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [
      name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );
}

function PinMark({ pin, frame, color, label }: { pin: Pin; frame: FrameRect; color: string; label: string }) {
  const radius = PIN_RADIUS;
  return (
    <g transform={`translate(${pin.x * frame.width},${pin.y * frame.height})`}>
      <path
        d={`M0 0 C-4 -9 -${radius} -13 -${radius} -${radius * 1.9} A${radius} ${radius} 0 1 1 ${radius} -${radius * 1.9} C${radius} -13 4 -9 0 0Z`}
        fill={color}
        stroke="#fff"
        strokeWidth="2.5"
      />
      <text
        x="0"
        y={-radius * 1.9 + 4}
        textAnchor="middle"
        fill="#fff"
        fontSize="11"
        fontWeight="700"
        fontFamily={DRAWING_FONT}
      >
        {label}
      </text>
    </g>
  );
}

/** The crosshair cursor in the drawing color (white outline so it shows on any frame). */
function crosshair(color: string): string {
  const stroke = encodeURIComponent(color);
  return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${stroke}' stroke-width='2'/></g></svg>") 13 13, crosshair`;
}

/** A point at 4 decimals, as the comments save it. */
const rounded = (value: number): number => Number(value.toFixed(4));

/**
 * The layer.
 *
 * @param props the video frame inside the stage.
 * @returns the SVG.
 */
export function DrawingLayer({ frame }: { frame: FrameRect }) {
  const review = useReview();
  const { meta } = useVideoMeta();
  const seconds = usePlayback((state) => state.currentTime);
  const paused = usePlayback((state) => state.paused);
  const selected = useReviewValue((state) => state.selected);
  const editing = useReviewValue((state) => state.editing);
  const hiddenPeople = useReviewValue((state) => state.hiddenPeople);
  const draft = useReviewValue((state) => state.draft);
  const tool = useReviewValue((state) => state.tool);
  const drawColor = useReviewValue((state) => state.drawColor);
  const name = useReviewValue((state) => state.name);
  const layerRef = useRef<SVGSVGElement>(null);
  const drawingRef = useRef(false);

  const activeComments = (meta.comments ?? []).filter(
    (comment) =>
      comment.id !== editing &&
      !hiddenPeople.has(comment.name) &&
      isCommentActive(comment, seconds, selected === comment.id && paused),
  );
  const shapes: DrawShape[] = [...activeComments.flatMap((comment) => comment.draw ?? []), ...draft.draw];

  const pointAt = (event: ReactPointerEvent): [number, number] => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return [0, 0];
    return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const current = review.state();
    const currentTool = current.tool;
    if (!currentTool) return;
    event.preventDefault();
    review.playback.pause();
    const previousIn = current.draft.tin;
    if (previousIn == null) review.updateDraft({ tin: review.playback.state().currentTime });
    const [x, y] = pointAt(event);
    const color = current.drawColor;
    if (currentTool === "pin") {
      review.updateDraft({ pin: { x: rounded(x), y: rounded(y) } });
      review.chooseTool(null);
      review.openPin(previousIn);
      return;
    }
    if (currentTool === "text") {
      const text = prompt("Texto:");
      if (text)
        review.updateDraft((draftNow) => ({
          draw: [...draftNow.draw, { tool: "text", color, x1: x, y1: y, x2: x, y2: y, text }],
        }));
      return;
    }
    const shape: DrawShape =
      currentTool === "pen"
        ? { tool: currentTool, color, pts: [[x, y]] }
        : { tool: currentTool, color, x1: x, y1: y, x2: x, y2: y };
    review.updateDraft((draftNow) => ({ draw: [...draftNow.draw, shape] }));
    drawingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!drawingRef.current) return;
    const [x, y] = pointAt(event);
    review.updateDraft((draftNow) => {
      const last = draftNow.draw.at(-1);
      if (!last) return {};
      const moved: DrawShape =
        last.tool === "pen" ? { ...last, pts: [...last.pts, [rounded(x), rounded(y)]] } : { ...last, x2: x, y2: y };
      return { draw: [...draftNow.draw.slice(0, -1), moved] };
    });
  };

  const stopDrawing = (): void => {
    drawingRef.current = false;
  };

  return (
    <svg
      ref={layerRef}
      className={cn(
        "pointer-events-none absolute z-(--layer-page-raised) touch-none overflow-visible",
        tool && "pointer-events-auto cursor-crosshair",
      )}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      style={{
        left: `${frame.left}px`,
        top: `${frame.top}px`,
        width: `${frame.width}px`,
        height: `${frame.height}px`,
        cursor: tool ? crosshair(drawColor) : undefined,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopDrawing}
      onPointerCancel={stopDrawing}
      aria-hidden="true"
    >
      {frame.width > 0 ? (
        <>
          {shapes.map((shape, shapeIndex) => (
            // the shapes have no id: their place in the list is what they are (a new one goes at the end)
            // oxlint-disable-next-line react/no-array-index-key
            <g key={shapeIndex}>
              {shapeParts(shape, frame.width, frame.height).map((part, partIndex) => (
                // oxlint-disable-next-line react/no-array-index-key
                <ShapeElement key={partIndex} part={part} />
              ))}
            </g>
          ))}
          {activeComments.map((comment) =>
            comment.pin ? (
              <PinMark
                key={comment.id}
                pin={comment.pin}
                frame={frame}
                color={comment.color || INK_COLOR}
                label={initials(comment.name)}
              />
            ) : null,
          )}
          {draft.pin ? (
            <PinMark
              pin={draft.pin}
              frame={frame}
              color={colorForName(meta, name, review.ownerName)}
              label={initials(name || "?")}
            />
          ) : null}
        </>
      ) : null}
    </svg>
  );
}
