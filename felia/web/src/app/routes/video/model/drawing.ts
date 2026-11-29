/**
 * Where the drawings land: the real video frame inside the player (without the black bars) and each shape in pixels of
 * that frame. The coordinates are saved from 0 to 1, so a drawing made on the computer lands in the same place on the
 * phone.
 */
import type { DrawShape } from "./video-meta.ts";

/** A rectangle in pixels. */
export interface FrameRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** One SVG element of a shape: its tag, its attributes and, for the text, its content. */
export interface ShapePart {
  tag: "polyline" | "rect" | "ellipse" | "line" | "polygon" | "text";
  attributes: Record<string, string | number>;
  text?: string;
}

/** The font of the text tool and the pins (the UI's). */
export const DRAWING_FONT = "'Bricolage Grotesque',system-ui,sans-serif";

/**
 * The video frame inside a box of `width` × `height` with `object-fit: contain`.
 *
 * @param width the box's width.
 * @param height the box's height.
 * @param aspectRatio the video's width / height.
 * @returns the frame's rectangle inside the box.
 */
export function fitFrame(width: number, height: number, aspectRatio: number): FrameRect {
  let frameWidth = width;
  let frameHeight = width / aspectRatio;
  if (frameHeight > height) {
    frameHeight = height;
    frameWidth = height * aspectRatio;
  }
  return { left: (width - frameWidth) / 2, top: (height - frameHeight) / 2, width: frameWidth, height: frameHeight };
}

/**
 * The SVG elements of a shape on a frame of `width` × `height` px: the same stroke and arrowheads as the old page.
 *
 * @param shape the saved shape (0 to 1).
 * @param width the frame's width.
 * @param height the frame's height.
 * @returns the elements to draw.
 */
export function shapeParts(shape: DrawShape, width: number, height: number): ShapePart[] {
  const strokeWidth = Math.max(2.5, width * 0.004);
  const color = shape.color;
  const at = (x: number, y: number): [number, number] => [x * width, y * height];
  if (shape.tool === "pen") {
    if (!shape.pts?.length) return [];
    const points = shape.pts.map(([x, y]) => at(x, y).join(",")).join(" ");
    return [
      {
        tag: "polyline",
        attributes: {
          points,
          fill: "none",
          stroke: color,
          "stroke-width": strokeWidth,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        },
      },
    ];
  }
  if (shape.tool === "text") {
    const [x, y] = at(shape.x1, shape.y1);
    const fontSize = Math.max(14, height * 0.045);
    return [
      {
        tag: "text",
        text: shape.text || "",
        attributes: {
          x,
          y,
          fill: color,
          "font-size": fontSize,
          "font-weight": "700",
          "font-family": DRAWING_FONT,
          // part of the drawing over the video (the Studio paints the same shapes), not the page's look: a black outline
          // keeps the text readable on any frame, whatever the theme (an SVG attribute takes no token)
          stroke: "#000",
          "stroke-width": fontSize * 0.08,
          "paint-order": "stroke",
        },
      },
    ];
  }
  const [x1, y1] = at(shape.x1, shape.y1);
  const [x2, y2] = at(shape.x2, shape.y2);
  if (shape.tool === "rect") {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    return [
      {
        tag: "rect",
        attributes: {
          x: left,
          y: top,
          width: Math.max(x1, x2) - left,
          height: Math.max(y1, y2) - top,
          fill: "none",
          stroke: color,
          "stroke-width": strokeWidth,
          rx: 3,
        },
      },
    ];
  }
  if (shape.tool === "ellipse") {
    return [
      {
        tag: "ellipse",
        attributes: {
          cx: (x1 + x2) / 2,
          cy: (y1 + y2) / 2,
          rx: Math.abs(x2 - x1) / 2,
          ry: Math.abs(y2 - y1) / 2,
          fill: "none",
          stroke: color,
          "stroke-width": strokeWidth,
        },
      },
    ];
  }
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLength = Math.max(14, width * 0.022);
  const corner = (offset: number): string =>
    `${x2 - headLength * Math.cos(angle + offset)},${y2 - headLength * Math.sin(angle + offset)}`;
  return [
    {
      tag: "line",
      attributes: { x1, y1, x2, y2, stroke: color, "stroke-width": strokeWidth, "stroke-linecap": "round" },
    },
    { tag: "polygon", attributes: { points: `${x2},${y2} ${corner(-0.45)} ${corner(0.45)}`, fill: color } },
  ];
}
