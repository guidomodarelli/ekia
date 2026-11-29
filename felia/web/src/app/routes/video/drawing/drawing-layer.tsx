/**
 * The drawing layer over the video: the drawings and pins of the comments at the current moment, the ones of the
 * comment being written and, with a tool in hand, where the person draws. It covers exactly the video frame (without
 * the black bars), so the 0-1 coordinates land in the same place on any screen.
 */
import { For, Match, Show, Switch, createMemo } from "solid-js";
import type { JSX } from "@solidjs/web";
import { DRAWING_FONT, shapeParts, type FrameRect, type ShapePart } from "../model/drawing.ts";
import { initials } from "../model/time.ts";
import { INK_COLOR, type DrawShape, type Pin, type VideoComment } from "../model/video-meta.ts";
import { useReview } from "../state/review-context.ts";
import styles from "./drawing.module.css";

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
export function ShapeElement(props: { part: ShapePart }): JSX.Element {
  return (
    <Switch>
      <Match when={props.part.tag === "polyline"}>
        <polyline {...props.part.attributes} />
      </Match>
      <Match when={props.part.tag === "rect"}>
        <rect {...props.part.attributes} />
      </Match>
      <Match when={props.part.tag === "ellipse"}>
        <ellipse {...props.part.attributes} />
      </Match>
      <Match when={props.part.tag === "line"}>
        <line {...props.part.attributes} />
      </Match>
      <Match when={props.part.tag === "polygon"}>
        <polygon {...props.part.attributes} />
      </Match>
      <Match when={props.part.tag === "text"}>
        <text {...props.part.attributes}>{props.part.text}</text>
      </Match>
    </Switch>
  );
}

function PinMark(props: { pin: Pin; frame: FrameRect; color: string; label: string }): JSX.Element {
  const radius = PIN_RADIUS;
  return (
    <g transform={`translate(${props.pin.x * props.frame.width},${props.pin.y * props.frame.height})`}>
      <path
        d={`M0 0 C-4 -9 -${radius} -13 -${radius} -${radius * 1.9} A${radius} ${radius} 0 1 1 ${radius} -${radius * 1.9} C${radius} -13 4 -9 0 0Z`}
        fill={props.color}
        stroke="#fff"
        stroke-width="2.5"
      />
      <text
        x="0"
        y={-radius * 1.9 + 4}
        text-anchor="middle"
        fill="#fff"
        font-size="11"
        font-weight="700"
        font-family={DRAWING_FONT}
      >
        {props.label}
      </text>
    </g>
  );
}

/** The crosshair cursor in the drawing color (white outline so it shows on any frame). */
function crosshair(color: string): string {
  const stroke = encodeURIComponent(color);
  return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${stroke}' stroke-width='2'/></g></svg>") 13 13, crosshair`;
}

/**
 * The layer.
 *
 * @param props the video frame inside the stage.
 * @returns the SVG.
 */
export function DrawingLayer(props: { frame: FrameRect }): JSX.Element {
  const review = useReview();
  let layer: SVGSVGElement | undefined;
  let drawing = false;

  const activeComments = createMemo(() => {
    const seconds = review.playback.currentTime();
    const paused = review.playback.paused();
    const selected = review.selected();
    const editing = review.editing();
    return (review.meta().comments ?? []).filter(
      (comment) =>
        comment.id !== editing &&
        review.isVisible(comment) &&
        isCommentActive(comment, seconds, selected === comment.id && paused),
    );
  });

  const shapes = createMemo<DrawShape[]>(() => [
    ...activeComments().flatMap((comment) => comment.draw ?? []),
    ...review.draft.draw,
  ]);

  const pointAt = (event: PointerEvent): [number, number] => {
    const rect = layer?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return [0, 0];
    return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
  };

  const onPointerDown = (event: PointerEvent): void => {
    const tool = review.tool();
    if (!tool) return;
    event.preventDefault();
    review.playback.pause();
    const previousIn = review.draft.tin;
    if (previousIn == null) review.setDraft((draft) => void (draft.tin = review.playback.currentTime()));
    const [x, y] = pointAt(event);
    const color = review.drawColor();
    if (tool === "pin") {
      review.setDraft((draft) => void (draft.pin = { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) }));
      review.chooseTool(null);
      review.openPin(previousIn);
      return;
    }
    if (tool === "text") {
      const text = prompt("Texto:");
      if (text)
        review.setDraft((draft) => void draft.draw.push({ tool: "text", color, x1: x, y1: y, x2: x, y2: y, text }));
      return;
    }
    const shape: DrawShape =
      tool === "pen" ? { tool, color, pts: [[x, y]] } : { tool, color, x1: x, y1: y, x2: x, y2: y };
    review.setDraft((draft) => void draft.draw.push(shape));
    drawing = true;
    layer?.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!drawing) return;
    const [x, y] = pointAt(event);
    review.setDraft((draft) => {
      const last = draft.draw[draft.draw.length - 1];
      if (!last) return;
      if (last.tool === "pen") last.pts.push([Number(x.toFixed(4)), Number(y.toFixed(4))]);
      else {
        last.x2 = x;
        last.y2 = y;
      }
    });
  };

  return (
    <svg
      ref={(element) => (layer = element)}
      class={[styles.layer, { [styles.layerDrawing ?? ""]: !!review.tool() }]}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${props.frame.width} ${props.frame.height}`}
      style={{
        left: `${props.frame.left}px`,
        top: `${props.frame.top}px`,
        width: `${props.frame.width}px`,
        height: `${props.frame.height}px`,
        cursor: review.tool() ? crosshair(review.drawColor()) : undefined,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drawing = false)}
      onPointerCancel={() => (drawing = false)}
      aria-hidden="true"
    >
      <Show when={props.frame.width > 0}>
        <For each={shapes()}>
          {(shape) => (
            <g>
              <For each={shapeParts(shape, props.frame.width, props.frame.height)}>
                {(part) => <ShapeElement part={part} />}
              </For>
            </g>
          )}
        </For>
        <For each={activeComments().filter((comment) => comment.pin)}>
          {(comment) => (
            <PinMark
              pin={comment.pin as Pin}
              frame={props.frame}
              color={comment.color || INK_COLOR}
              label={initials(comment.name)}
            />
          )}
        </For>
        <Show when={review.draft.pin}>
          {(pin) => (
            <PinMark pin={pin()} frame={props.frame} color={review.myColor()} label={initials(review.name() || "?")} />
          )}
        </Show>
      </Show>
    </svg>
  );
}
