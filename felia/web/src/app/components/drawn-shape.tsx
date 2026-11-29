/**
 * A comment's mark drawn over a frame of the video or a slide of the Estudio, as SVG: {@link DrawnShape} paints one
 * shape (its elements come from the model's `shapeParts`) and {@link drawingCursor} is the crosshair in the drawing
 * color both layers show while a tool is on.
 */
import { shapeParts, type ShapePart } from "../routes/video/model/drawing.ts";
import type { DrawShape } from "../routes/video/model/video-meta.ts";

/**
 * The shape's attributes as React wants them: `stroke-width` → `strokeWidth` (the model writes SVG's names).
 *
 * @param attributes the attributes with SVG's names.
 * @returns the same attributes with React's names.
 */
function reactAttributes(attributes: ShapePart["attributes"]): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [
      name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );
}

/**
 * One SVG element of a shape.
 *
 * @param props the element's tag, attributes and text.
 * @returns the element.
 */
function ShapePartElement({ part }: { part: ShapePart }) {
  const attributes = reactAttributes(part.attributes);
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
 * One drawn shape, in a layer whose `viewBox` is `width` × `height` (the shape's coordinates go from 0 to 1).
 *
 * @param props the shape and the layer's size.
 * @returns the shape's SVG group.
 */
export function DrawnShape({ shape, width, height }: { shape: DrawShape; width: number; height: number }) {
  return (
    <g>
      {shapeParts(shape, width, height).map((part, partIndex) => (
        // a shape's parts are fixed by its tool: the index is the part
        // oxlint-disable-next-line react/no-array-index-key
        <ShapePartElement key={partIndex} part={part} />
      ))}
    </g>
  );
}

/**
 * The crosshair cursor in the drawing color, with a white outline so it shows on any frame or slide.
 *
 * @param color the drawing color.
 * @returns the CSS `cursor` value.
 */
export function drawingCursor(color: string): string {
  const stroke = encodeURIComponent(color);
  return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${stroke}' stroke-width='2'/></g></svg>") 13 13, crosshair`;
}
