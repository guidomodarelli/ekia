/**
 * The drawings over the video: the comments' ones at their moment and the one being made. Shapes come in coordinates
 * from 0 to 1 over the video frame (the same as on the computer), so they land on the same spot on any screen.
 */
import { DRAW_COLORS } from "./lite-constants.ts";
import type { Shape, VideoComment } from "./lite-queries.ts";

/** A shape's color when it has none: the first drawing color (data, the same red the computer uses). */
const DEFAULT_SHAPE_COLOR = DRAW_COLORS[0].value;
/**
 * A pin without a color of its own, and the ring around every pin: the dark stage's background and text (ReUI's dark
 * tokens; the drawing lives inside the reel's `.dark` stage).
 */
const PIN_STYLE = { fill: "var(--background)", stroke: "var(--foreground)" } as const;
/** The halo around a text on the video, so it reads over any frame: the stage's background at half. */
const TEXT_HALO = "color-mix(in oklab, var(--background) 50%, transparent)";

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
export function InkShape({ shape, width, height }: { shape: Shape; width: number; height: number }) {
  const color = shape.color || DEFAULT_SHAPE_COLOR;
  const strokeWidth = Math.max(2.5, width * 0.006);
  const x = (value: number | undefined) => (value ?? 0) * width;
  const y = (value: number | undefined) => (value ?? 0) * height;
  const [x1, y1, x2, y2] = [x(shape.x1), y(shape.y1), x(shape.x2), y(shape.y2)];
  if (shape.tool === "rect")
    return (
      <rect
        x={Math.min(x1, x2)}
        y={Math.min(y1, y2)}
        width={Math.abs(x2 - x1)}
        height={Math.abs(y2 - y1)}
        rx="4"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
      />
    );
  if (shape.tool === "ellipse")
    return (
      <ellipse
        cx={(x1 + x2) / 2}
        cy={(y1 + y2) / 2}
        rx={Math.abs(x2 - x1) / 2}
        ry={Math.abs(y2 - y1) / 2}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
      />
    );
  if (shape.tool === "pen" && shape.pts)
    return (
      <polyline
        points={shape.pts.map(([pointX, pointY]) => `${x(pointX)},${y(pointY)}`).join(" ")}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  if (shape.tool === "arrow") {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const length = Math.max(10, width * 0.035);
    const tip = (turn: number) => `L${x2 - length * Math.cos(angle + turn)} ${y2 - length * Math.sin(angle + turn)}`;
    return (
      <g>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
        <path
          d={`M${x2} ${y2} ${tip(-0.45)} M${x2} ${y2} ${tip(0.45)}`}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="none"
        />
      </g>
    );
  }
  if (shape.tool === "text")
    return (
      <text
        x={x1}
        y={y1}
        fill={color}
        fontSize={String(Math.max(12, height * 0.045))}
        fontWeight="700"
        fontFamily="'Bricolage Grotesque',sans-serif"
        style={{ stroke: TEXT_HALO }}
        strokeWidth="0.6"
      >
        {shape.text ?? ""}
      </text>
    );
  return null;
}

/**
 * A comment's pin (a point on the frame).
 *
 * @param props the point, the frame's size and the comment's color.
 * @returns the SVG group.
 */
export function InkPin({
  pin,
  width,
  height,
  color,
}: {
  pin: { x: number; y: number };
  width: number;
  height: number;
  color?: string | undefined;
}) {
  return (
    <g transform={`translate(${pin.x * width},${pin.y * height})`}>
      <circle r="8" style={color ? { ...PIN_STYLE, fill: color } : PIN_STYLE} strokeWidth="2.5" />
    </g>
  );
}

/**
 * The comments' drawings and pins that are on screen now, and the draft's shapes.
 *
 * @param props what to draw and the frame's size.
 * @returns the SVG content.
 */
export function InkLayer({
  comments,
  draft,
  width,
  height,
}: {
  comments: VideoComment[];
  draft: Shape[];
  width: number;
  height: number;
}) {
  return (
    <>
      {comments.map((comment) => (
        <g key={comment.id}>
          {(comment.draw ?? []).map((shape, index) => (
            <InkShape key={index} shape={shape} width={width} height={height} />
          ))}
          {comment.pin ? <InkPin pin={comment.pin} width={width} height={height} color={comment.color} /> : null}
        </g>
      ))}
      {draft.map((shape, index) => (
        <InkShape key={`draft-${index}`} shape={shape} width={width} height={height} />
      ))}
    </>
  );
}
