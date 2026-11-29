/**
 * The drawings over the video: the comments' ones at their moment and the one being made. Shapes come in coordinates
 * from 0 to 1 over the video frame (the same as on the computer), so they land on the same spot on any screen.
 */
import { Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Shape, VideoComment } from "./lite-queries.ts";

/** A shape's color when it has none. */
const DEFAULT_SHAPE_COLOR = "#EF4444";

/**
 * Whether a comment is on screen at `time`: a range while the playhead is inside it; a point for a moment around it,
 * or while paused when it is the comment picked in the drawer.
 */
export function isCommentActive(
  comment: VideoComment,
  time: number,
  selectedId: string | null,
  paused: boolean,
): boolean {
  if (comment.out != null) return time >= comment.t - 0.02 && time <= comment.out + 0.02;
  return Math.abs(time - comment.t) < 0.35 || (selectedId === comment.id && paused);
}

/**
 * One shape, scaled to the frame.
 *
 * @param props the shape and the frame's size in px.
 * @returns the SVG group.
 */
export function InkShape(props: { shape: Shape; width: number; height: number }): JSX.Element {
  const color = () => props.shape.color || DEFAULT_SHAPE_COLOR;
  const strokeWidth = () => Math.max(2.5, props.width * 0.006);
  const x = (value: number | undefined) => (value ?? 0) * props.width;
  const y = (value: number | undefined) => (value ?? 0) * props.height;
  const arrowHead = () => {
    const [x1, y1, x2, y2] = [x(props.shape.x1), y(props.shape.y1), x(props.shape.x2), y(props.shape.y2)];
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const length = Math.max(10, props.width * 0.035);
    const tip = (turn: number) => `L${x2 - length * Math.cos(angle + turn)} ${y2 - length * Math.sin(angle + turn)}`;
    return `M${x2} ${y2} ${tip(-0.45)} M${x2} ${y2} ${tip(0.45)}`;
  };
  return (
    <g>
      <Switch>
        <Match when={props.shape.tool === "rect"}>
          <rect
            x={Math.min(x(props.shape.x1), x(props.shape.x2))}
            y={Math.min(y(props.shape.y1), y(props.shape.y2))}
            width={Math.abs(x(props.shape.x2) - x(props.shape.x1))}
            height={Math.abs(y(props.shape.y2) - y(props.shape.y1))}
            rx="4"
            fill="none"
            stroke={color()}
            stroke-width={strokeWidth()}
          />
        </Match>
        <Match when={props.shape.tool === "ellipse"}>
          <ellipse
            cx={(x(props.shape.x1) + x(props.shape.x2)) / 2}
            cy={(y(props.shape.y1) + y(props.shape.y2)) / 2}
            rx={Math.abs(x(props.shape.x2) - x(props.shape.x1)) / 2}
            ry={Math.abs(y(props.shape.y2) - y(props.shape.y1)) / 2}
            fill="none"
            stroke={color()}
            stroke-width={strokeWidth()}
          />
        </Match>
        <Match when={props.shape.tool === "pen" && props.shape.pts}>
          <polyline
            points={(props.shape.pts ?? []).map(([px, py]) => `${x(px)},${y(py)}`).join(" ")}
            fill="none"
            stroke={color()}
            stroke-width={strokeWidth()}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </Match>
        <Match when={props.shape.tool === "arrow"}>
          <line
            x1={x(props.shape.x1)}
            y1={y(props.shape.y1)}
            x2={x(props.shape.x2)}
            y2={y(props.shape.y2)}
            stroke={color()}
            stroke-width={strokeWidth()}
            stroke-linecap="round"
          />
          <path d={arrowHead()} stroke={color()} stroke-width={strokeWidth()} stroke-linecap="round" fill="none" />
        </Match>
        <Match when={props.shape.tool === "text"}>
          <text
            x={x(props.shape.x1)}
            y={y(props.shape.y1)}
            fill={color()}
            font-size={String(Math.max(12, props.height * 0.045))}
            font-weight="700"
            font-family="'Bricolage Grotesque',sans-serif"
            stroke="rgba(0,0,0,.5)"
            stroke-width="0.6"
          >
            {props.shape.text ?? ""}
          </text>
        </Match>
      </Switch>
    </g>
  );
}

/**
 * A comment's pin (a point on the frame).
 *
 * @param props the point, the frame's size and the comment's color.
 * @returns the SVG group.
 */
export function InkPin(props: {
  pin: { x: number; y: number };
  width: number;
  height: number;
  color?: string | undefined;
}): JSX.Element {
  return (
    <g transform={`translate(${props.pin.x * props.width},${props.pin.y * props.height})`}>
      <circle r="8" fill={props.color || "#121215"} stroke="#fff" stroke-width="2.5" />
    </g>
  );
}

/**
 * The comments' drawings and pins that are on screen now, and the draft's shapes.
 *
 * @param props what to draw and the frame's size.
 * @returns the SVG content.
 */
export function InkLayer(props: {
  comments: VideoComment[];
  draft: Shape[];
  width: number;
  height: number;
}): JSX.Element {
  return (
    <>
      {props.comments.map((comment) => (
        <>
          {(comment.draw ?? []).map((shape) => (
            <InkShape shape={shape} width={props.width} height={props.height} />
          ))}
          <Show when={comment.pin}>
            {(pin) => <InkPin pin={pin()} width={props.width} height={props.height} color={comment.color} />}
          </Show>
        </>
      ))}
      {props.draft.map((shape) => (
        <InkShape shape={shape} width={props.width} height={props.height} />
      ))}
    </>
  );
}
