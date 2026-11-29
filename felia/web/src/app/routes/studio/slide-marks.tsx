/**
 * Marking on a still slide, the same tools as on a video: rectangle, circle, arrow, pencil and text, red or green,
 * undo. The marks are saved from 0 to 1 over the slide's image, with the shape the server's `cleanDraw` accepts.
 *
 * - {@link useSlideMarks}: the marks of the comment being written, the tool and the color.
 * - {@link MarksToolbar}: the bar, with the shortcuts R E A P T, Esc (lets go of the tool) and ⌘Z / Ctrl+Z.
 * - {@link MarksLayer}: the layer over the slide, with the saved comments' marks under the person's own.
 */
import { Circle, MoveUpRight, Pencil, RectangleHorizontal, Type, Undo2, type LucideIcon } from "lucide-react";
import {
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Separator } from "../../../ui/feedback.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { shapeParts, type ShapePart } from "../video/model/drawing.ts";
import type { DrawShape } from "../video/model/video-meta.ts";

/** A tool that draws. */
export type MarkTool = "rect" | "ellipse" | "arrow" | "pen" | "text";

/** The two colors, with what each one means (the drawing color is remembered like on the video page). */
export const MARK_COLORS = [
  { color: "#EF4444", label: "Rojo: algo para cambiar" },
  { color: "#22C55E", label: "Verde: así queda" },
] as const;
const COLOR_STORAGE_KEY = "draw_color";
const DEFAULT_COLOR = MARK_COLORS[0].color;
/** The color of a saved mark that comes without one (nor its comment). */
const DEFAULT_SAVED_COLOR = "#22C55E";

/** The limits the server also keeps. */
const MAX_MARKS = 200;
const MAX_POINTS = 1500;
const MAX_TEXT_LENGTH = 200;
/** A drag shorter than this (0 to 1) leaves nothing, like a tap on the video page. */
const MIN_DRAG = 0.01;
const TOO_MANY_MARKS = "Llegaste al máximo de marcas: deshacé alguna.";

const TOOLS: readonly { tool: MarkTool; label: string; key: string; Icon: LucideIcon }[] = [
  { tool: "rect", label: "Rectángulo", key: "R", Icon: RectangleHorizontal },
  { tool: "ellipse", label: "Círculo", key: "E", Icon: Circle },
  { tool: "arrow", label: "Flecha", key: "A", Icon: MoveUpRight },
  { tool: "pen", label: "Lápiz", key: "P", Icon: Pencil },
  { tool: "text", label: "Texto", key: "T", Icon: Type },
];
const SHORTCUTS: Record<string, MarkTool> = { r: "rect", e: "ellipse", a: "arrow", p: "pen", t: "text" };

const roundCoordinate = (value: number): number => Number(Math.max(0, Math.min(1, value)).toFixed(4));

function savedColor(): string {
  try {
    const saved = localStorage.getItem(COLOR_STORAGE_KEY);
    return MARK_COLORS.some((entry) => entry.color === saved) ? (saved as string) : DEFAULT_COLOR;
  } catch (storageError) {
    console.warn("slide-marks:savedColor no se pudo leer draw_color", storageError);
    return DEFAULT_COLOR;
  }
}

/** Whether the last mark is only a tap (no drag): it leaves nothing. */
function isTooSmall(shape: DrawShape): boolean {
  if (shape.tool === "pen") return shape.pts.length < 2;
  if (shape.tool === "text") return false;
  return Math.abs(shape.x2 - shape.x1) < MIN_DRAG && Math.abs(shape.y2 - shape.y1) < MIN_DRAG;
}

/** The small field of the Text tool, where it was tapped. */
interface TextField {
  x: number;
  y: number;
  color: string;
}

/** The marks of the comment being written. */
export interface SlideMarks {
  shapes: DrawShape[];
  tool: MarkTool | null;
  color: string;
  textField: TextField | null;
  setTool(tool: MarkTool | null): void;
  setColor(color: string): void;
  /** Adds a mark; says so when there are already too many. */
  add(shape: DrawShape): boolean;
  /** Changes the last mark (while dragging). */
  updateLast(change: (shape: DrawShape) => DrawShape): void;
  /** The drag ended: a mark that is only a tap goes away. */
  finishDrag(): void;
  undo(): void;
  clear(): void;
  openText(x: number, y: number): void;
  /** Closes the Text tool's field, keeping what was written in it (`null`: drops it). */
  closeText(text: string | null): void;
}

/**
 * The marks of a slide's comment.
 *
 * @param notify how to tell the person something (a toast).
 * @returns the marks.
 */
export function useSlideMarks(notify: (text: string) => void): SlideMarks {
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const [tool, setToolState] = useState<MarkTool | null>(null);
  const [color, setColorState] = useState(savedColor);
  const [textField, setTextField] = useState<TextField | null>(null);
  // The field that is open right now, read at once: Enter and the blur that follows both close it, only once.
  const openFieldRef = useRef<TextField | null>(null);

  const closeText = (text: string | null): void => {
    const field = openFieldRef.current;
    if (!field) return;
    openFieldRef.current = null;
    setTextField(null);
    const written = (text ?? "").trim().slice(0, MAX_TEXT_LENGTH);
    if (written)
      setShapes((list) => [
        ...list,
        { tool: "text", color: field.color, x1: field.x, y1: field.y, x2: field.x, y2: field.y, text: written },
      ]);
  };
  const dropTextField = (): void => {
    openFieldRef.current = null;
    setTextField(null);
  };

  return {
    shapes,
    tool,
    color,
    textField,
    setTool: (next) => {
      if (!next) closeText(null);
      setToolState(next);
    },
    setColor: (next) => {
      setColorState(next);
      try {
        localStorage.setItem(COLOR_STORAGE_KEY, next);
      } catch (storageError) {
        console.warn("slide-marks:setColor no se pudo guardar draw_color", storageError);
      }
    },
    add: (shape) => {
      if (shapes.length >= MAX_MARKS) {
        notify(TOO_MANY_MARKS);
        return false;
      }
      setShapes((list) => [...list, shape]);
      return true;
    },
    updateLast: (change) =>
      setShapes((list) => (list.length ? [...list.slice(0, -1), change(list[list.length - 1] as DrawShape)] : list)),
    finishDrag: () =>
      setShapes((list) => {
        const last = list.at(-1);
        return last && isTooSmall(last) ? list.slice(0, -1) : list;
      }),
    undo: () => {
      if (openFieldRef.current) {
        dropTextField();
        return;
      }
      setShapes((list) => list.slice(0, -1));
    },
    clear: () => {
      dropTextField();
      setShapes([]);
    },
    openText: (x, y) => {
      if (shapes.length >= MAX_MARKS) {
        notify(TOO_MANY_MARKS);
        return;
      }
      const field = { x, y, color };
      openFieldRef.current = field;
      setTextField(field);
    },
    closeText,
  };
}

/** Whether the person is typing or a dialog is open: then the letters are not shortcuts. */
function shortcutsPaused(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return true;
  return !!document.querySelector("[aria-modal='true']");
}

/** The bar's buttons: 30 px with a mouse, 44 px on small screens or with a finger. */
const TOOL_BUTTON =
  "h-[30px] rounded-[7px] max-[900px]:h-11 max-[900px]:min-w-11 pointer-coarse:h-11 pointer-coarse:min-w-11";

/**
 * The tools bar and its keyboard shortcuts.
 *
 * @param props the marks it acts on.
 * @returns the bar.
 */
export function MarksToolbar({ marks }: { marks: SlideMarks }) {
  const toggle = (tool: MarkTool) => marks.setTool(marks.tool === tool ? null : tool);
  const onKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    if (shortcutsPaused()) return;
    const key = event.key.toLowerCase();
    if (event.key === "Escape") {
      if (marks.tool) {
        event.preventDefault();
        marks.setTool(null);
      }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === "z") {
      event.preventDefault();
      marks.undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tool = SHORTCUTS[key];
    if (tool) {
      event.preventDefault();
      toggle(tool);
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  return (
    <div
      className="flex min-h-[46px] flex-wrap items-center gap-1 px-2"
      role="toolbar"
      aria-label="Herramientas para marcar"
    >
      <span className="flex gap-0.5">
        {TOOLS.map(({ tool, label, key, Icon }) => (
          <Tooltip key={tool} label={`${label} (${key})`}>
            <Button
              variant="ghost"
              size="compact"
              aria-label={label}
              aria-pressed={marks.tool === tool}
              className={cn(
                TOOL_BUTTON,
                "px-2.5 font-medium @max-[600px]/slide-canvas:px-2 aria-pressed:bg-brand-soft aria-pressed:font-semibold aria-pressed:text-brand",
              )}
              onClick={() => toggle(tool)}
            >
              <Icon aria-hidden="true" className="size-4" strokeWidth={1.9} />
              <span className="@max-[600px]/slide-canvas:hidden">{label}</span>
            </Button>
          </Tooltip>
        ))}
      </span>
      <Separator orientation="vertical" className="mx-0.5 h-5 data-vertical:self-center" />
      <span className="flex gap-0.5">
        {MARK_COLORS.map((swatch) => (
          <Tooltip key={swatch.color} label={swatch.label}>
            <Button
              variant="ghost"
              size="icon-compact"
              aria-label={swatch.label}
              aria-pressed={marks.color === swatch.color}
              className={cn(
                TOOL_BUTTON,
                "w-[30px] max-[900px]:w-11 pointer-coarse:w-11 aria-pressed:shadow-[inset_0_0_0_2px_var(--swatch)]",
              )}
              style={{ "--swatch": swatch.color } as CSSProperties}
              onClick={() => marks.setColor(swatch.color)}
            >
              <span aria-hidden="true" className="size-4 rounded-full bg-(--swatch)" />
            </Button>
          </Tooltip>
        ))}
      </span>
      <Separator orientation="vertical" className="mx-0.5 h-5 data-vertical:self-center" />
      <Tooltip label="Deshacer (⌘Z)">
        <Button
          variant="ghost"
          size="compact"
          aria-label="Deshacer"
          className={cn(TOOL_BUTTON, "px-2.5 font-medium @max-[600px]/slide-canvas:px-2")}
          disabled={!marks.shapes.length && !marks.textField}
          onClick={() => marks.undo()}
        >
          <Undo2 aria-hidden="true" className="size-4" strokeWidth={1.9} />
          <span className="@max-[600px]/slide-canvas:hidden">Deshacer</span>
        </Button>
      </Tooltip>
    </div>
  );
}

/** The crosshair cursor in the drawing color (white outline so it shows on any slide), the video page's. */
function crosshair(color: string): string {
  const stroke = encodeURIComponent(color);
  return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${stroke}' stroke-width='2'/></g></svg>") 13 13, crosshair`;
}

/** An SVG attribute's name as React takes it (`stroke-width` → `strokeWidth`). */
const reactAttributeName = (name: string): string =>
  name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());

/**
 * One SVG element of a shape, from {@link shapeParts}.
 *
 * @param props the element's tag, attributes and text.
 * @returns the element.
 */
function ShapePartElement({ part }: { part: ShapePart }) {
  const attributes = Object.fromEntries(
    Object.entries(part.attributes).map(([name, value]) => [reactAttributeName(name), value]),
  );
  const Tag = part.tag;
  return Tag === "text" ? <text {...attributes}>{part.text}</text> : <Tag {...attributes} />;
}

/** The saved comments' marks, only to look at: the comment's color for the marks that come without one. */
export interface OtherMarks {
  draw: DrawShape[];
  color?: string | undefined;
}

/**
 * The layer over the slide. It covers the slide's box (the box has exactly the image's shape), so 0 to 1 is the
 * image's.
 *
 * @param props the marks being written and the saved comments' marks.
 * @returns the layer and the Text tool's field.
 */
export function MarksLayer({ marks, others }: { marks: SlideMarks; others: OtherMarks[] }) {
  const layerRef = useRef<SVGSVGElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const draggingRef = useRef(false);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const measure = () => {
      const box = layer.getBoundingClientRect();
      setSize({ width: box.width, height: box.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layer);
    return () => observer.disconnect();
  }, []);

  // The Text tool's field takes the focus once it shows (after the tap that opened it).
  useEffect(() => {
    if (!marks.textField) return;
    const timer = setTimeout(() => textInputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [marks.textField]);

  const pointAt = (event: ReactPointerEvent): [number, number] => {
    const box = layerRef.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return [0, 0];
    return [
      roundCoordinate((event.clientX - box.left) / box.width),
      roundCoordinate((event.clientY - box.top) / box.height),
    ];
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const tool = marks.tool;
    if (!tool || event.button > 0) return;
    event.preventDefault();
    marks.closeText(textInputRef.current?.value ?? null); // a text being written stays, like pressing Enter
    const [x, y] = pointAt(event);
    const color = marks.color;
    if (tool === "text") {
      marks.openText(x, y);
      return;
    }
    const shape: DrawShape =
      tool === "pen" ? { tool, color, pts: [[x, y]] } : { tool, color, x1: x, y1: y, x2: x, y2: y };
    if (!marks.add(shape)) return;
    draggingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!draggingRef.current) return;
    const [x, y] = pointAt(event);
    marks.updateLast((shape) => {
      if (shape.tool === "pen")
        return shape.pts.length < MAX_POINTS ? { ...shape, pts: [...shape.pts, [x, y]] } : shape;
      return shape.tool === "text" ? shape : { ...shape, x2: x, y2: y };
    });
  };
  const release = (): void => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    marks.finishDrag();
  };
  const onTextKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation(); // letters are not shortcuts while typing
    if (event.key === "Enter") {
      event.preventDefault();
      marks.closeText(event.currentTarget.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      marks.closeText(null);
    }
  };

  const shapesToPaint: DrawShape[] = [
    ...others.flatMap((comment) =>
      comment.draw.map(
        (shape) => ({ ...shape, color: shape.color || comment.color || DEFAULT_SAVED_COLOR }) as DrawShape,
      ),
    ),
    ...marks.shapes,
  ];
  const field = marks.textField;

  return (
    <>
      <svg
        ref={layerRef}
        data-marks-layer=""
        className={cn(
          "absolute inset-0 z-(--layer-page-raised) size-full touch-none overflow-visible",
          marks.tool ? "pointer-events-auto" : "pointer-events-none",
        )}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${size.width || 1} ${size.height || 1}`}
        style={{ cursor: marks.tool ? crosshair(marks.color) : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        aria-hidden="true"
      >
        {size.width > 0
          ? shapesToPaint.map((shape, index) => (
              // the marks only grow or shrink at the end: the index is the mark
              // oxlint-disable-next-line react/no-array-index-key
              <g key={index}>
                {shapeParts(shape, size.width, size.height).map((part, partIndex) => (
                  // oxlint-disable-next-line react/no-array-index-key
                  <ShapePartElement key={partIndex} part={part} />
                ))}
              </g>
            ))
          : null}
      </svg>
      {field ? (
        <TextInput
          // a new field for each tap
          key={`${field.x},${field.y}`}
          ref={textInputRef}
          className="absolute z-(--layer-page-floating) h-auto max-w-[80%] min-w-[120px] -translate-y-full rounded-md border-2 border-current bg-white/96 px-2 py-1 text-sm font-bold shadow-[0_6px_18px_rgba(0,0,0,0.18)] focus-visible:border-current focus-visible:ring-0"
          maxLength={MAX_TEXT_LENGTH}
          placeholder="Escribí y Enter"
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore=""
          style={{
            left: `${Math.min(field.x, 0.98) * 100}%`,
            top: `${field.y * 100}%`,
            color: field.color,
            borderColor: field.color,
          }}
          onKeyDown={onTextKeyDown}
          onBlur={(event) => {
            const text = event.currentTarget.value;
            setTimeout(() => marks.closeText(text), 0);
          }}
        />
      ) : null}
    </>
  );
}
