/**
 * Marking on a still slide, the same tools as on a video: rectangle, circle, arrow, pencil and text, red or green,
 * undo. The marks are saved from 0 to 1 over the slide's image, with the shape `cleanDraw` in `_worker.js` accepts.
 *
 * - {@link createSlideMarks}: the marks of the comment being written, the tool and the color.
 * - {@link MarksToolbar}: the bar, with the shortcuts R E A P T, Esc (lets go of the tool) and ⌘Z / Ctrl+Z.
 * - {@link MarksLayer}: the layer over the slide, with the saved comments' marks under the person's own.
 */
import { For, Show, createSignal, onSettled, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ariaFlag } from "../video/model/aria.ts";
import { shapeParts } from "../video/model/drawing.ts";
import type { DrawShape } from "../video/model/video-meta.ts";
import { ShapeElement } from "../video/drawing/drawing-layer.tsx";
import styles from "./slide-marks.module.css";

/** A tool that draws. */
export type MarkTool = "rect" | "ellipse" | "arrow" | "pen" | "text";

/** The two colors, with what each one means (the drawing color is remembered like on the video page). */
export const MARK_COLORS = [
  { color: "#EF4444", label: "Rojo: algo para cambiar" },
  { color: "#22C55E", label: "Verde: así queda" },
] as const;
const COLOR_STORAGE_KEY = "felia_draw_color";
const DEFAULT_COLOR = MARK_COLORS[0].color;

/** The limits `_worker.js` also keeps. */
const MAX_MARKS = 200;
const MAX_POINTS = 1500;
const MAX_TEXT_LENGTH = 200;
/** A drag shorter than this (0 to 1) leaves nothing, like a tap on the video page. */
const MIN_DRAG = 0.01;

const TOOLS: readonly { tool: MarkTool; label: string; key: string; icon: JSX.Element }[] = [
  { tool: "rect", label: "Rectángulo", key: "R", icon: <rect x="4" y="6" width="16" height="12" rx="1.5" /> },
  { tool: "ellipse", label: "Círculo", key: "E", icon: <ellipse cx="12" cy="12" rx="8.5" ry="6.5" /> },
  { tool: "arrow", label: "Flecha", key: "A", icon: <path d="M5 19 19 5M9 5h10v10" /> },
  { tool: "pen", label: "Lápiz", key: "P", icon: <path d="M4 20h4L19 9l-4-4L4 16z" /> },
  { tool: "text", label: "Texto", key: "T", icon: <path d="M5 6h14M12 6v13" /> },
];
const SHORTCUTS: Record<string, MarkTool> = { r: "rect", e: "ellipse", a: "arrow", p: "pen", t: "text" };

const roundCoordinate = (value: number): number => Number(Math.max(0, Math.min(1, value)).toFixed(4));

function savedColor(): string {
  try {
    const saved = localStorage.getItem(COLOR_STORAGE_KEY);
    return MARK_COLORS.some((entry) => entry.color === saved) ? (saved as string) : DEFAULT_COLOR;
  } catch (storageError) {
    console.warn("slide-marks:savedColor no se pudo leer felia_draw_color", storageError);
    return DEFAULT_COLOR;
  }
}

/** The small field of the Text tool, where it was tapped. */
interface TextField {
  x: number;
  y: number;
  color: string;
}

/** The marks of the comment being written. */
export interface SlideMarks {
  shapes: Accessor<DrawShape[]>;
  tool: Accessor<MarkTool | null>;
  color: Accessor<string>;
  textField: Accessor<TextField | null>;
  setTool(tool: MarkTool | null): void;
  setColor(color: string): void;
  /** Adds a mark; says so when there are already too many. */
  add(shape: DrawShape): boolean;
  /** Changes the last mark (while dragging). */
  updateLast(change: (shape: DrawShape) => DrawShape): void;
  removeLast(): void;
  undo(): void;
  clear(): void;
  openText(x: number, y: number): void;
  closeText(text: string | null): void;
}

/**
 * Creates the marks of a slide's comment.
 *
 * @param notify how to tell the person something (a toast).
 * @returns the marks.
 */
export function createSlideMarks(notify: (text: string) => void): SlideMarks {
  const [shapes, setShapes] = createSignal<DrawShape[]>([]);
  const [tool, setToolSignal] = createSignal<MarkTool | null>(null);
  const [color, setColorSignal] = createSignal(savedColor());
  const [textField, setTextField] = createSignal<TextField | null>(null);
  let openField: TextField | null = null;

  const closeText = (text: string | null): void => {
    const field = openField;
    if (!field) return;
    openField = null;
    setTextField(null);
    const written = (text ?? "").trim().slice(0, MAX_TEXT_LENGTH);
    if (written)
      setShapes((list) => [
        ...list,
        { tool: "text", color: field.color, x1: field.x, y1: field.y, x2: field.x, y2: field.y, text: written },
      ]);
  };

  return {
    shapes,
    tool,
    color,
    textField,
    setTool: (next) => {
      if (!next) closeText(null);
      setToolSignal(next);
    },
    setColor: (next) => {
      setColorSignal(next);
      try {
        localStorage.setItem(COLOR_STORAGE_KEY, next);
      } catch (storageError) {
        console.warn("slide-marks:setColor no se pudo guardar felia_draw_color", storageError);
      }
    },
    add: (shape) => {
      if (shapes().length >= MAX_MARKS) {
        notify("Llegaste al máximo de marcas: deshacé alguna.");
        return false;
      }
      setShapes((list) => [...list, shape]);
      return true;
    },
    updateLast: (change) =>
      setShapes((list) => (list.length ? [...list.slice(0, -1), change(list[list.length - 1] as DrawShape)] : list)),
    removeLast: () => setShapes((list) => list.slice(0, -1)),
    undo: () => {
      if (openField) {
        openField = null;
        setTextField(null);
        return;
      }
      setShapes((list) => list.slice(0, -1));
    },
    clear: () => {
      openField = null;
      setTextField(null);
      setShapes([]);
    },
    openText: (x, y) => {
      if (shapes().length >= MAX_MARKS) {
        notify("Llegaste al máximo de marcas: deshacé alguna.");
        return;
      }
      openField = { x, y, color: color() };
      setTextField(openField);
    },
    closeText,
  };
}

const ToolIcon = (props: { children: JSX.Element }): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {props.children}
  </svg>
);

/** Whether the person is typing or a dialog is open: then the letters are not shortcuts. */
function shortcutsPaused(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return true;
  return !!document.querySelector("[aria-modal='true']");
}

/**
 * The tools bar and its keyboard shortcuts.
 *
 * @param props the marks it acts on.
 * @returns the bar.
 */
export function MarksToolbar(props: { marks: SlideMarks }): JSX.Element {
  const toggle = (tool: MarkTool) => props.marks.setTool(props.marks.tool() === tool ? null : tool);
  const onKeyDown = (event: KeyboardEvent): void => {
    if (shortcutsPaused()) return;
    const key = event.key.toLowerCase();
    if (event.key === "Escape") {
      if (props.marks.tool()) {
        event.preventDefault();
        props.marks.setTool(null);
      }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === "z") {
      event.preventDefault();
      props.marks.undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tool = SHORTCUTS[key];
    if (tool) {
      event.preventDefault();
      toggle(tool);
    }
  };
  onSettled(() => {
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div class={styles.bar} role="toolbar" aria-label="Herramientas para marcar">
      <span class={styles.group}>
        <For each={TOOLS}>
          {(item) => (
            <button
              type="button"
              class={`${styles.tool} ${props.marks.tool() === item.tool ? styles.on : ""}`}
              title={`${item.label} (${item.key})`}
              aria-pressed={ariaFlag(props.marks.tool() === item.tool)}
              onClick={() => toggle(item.tool)}
            >
              <ToolIcon>{item.icon}</ToolIcon>
              <span class={styles.toolName}>{item.label}</span>
            </button>
          )}
        </For>
      </span>
      <span class={styles.separator} />
      <span class={styles.group}>
        <For each={MARK_COLORS}>
          {(swatch) => (
            <button
              type="button"
              class={`${styles.swatch} ${props.marks.color() === swatch.color ? styles.on : ""}`}
              style={{ "--swatch": swatch.color }}
              title={swatch.label}
              aria-label={swatch.label}
              aria-pressed={ariaFlag(props.marks.color() === swatch.color)}
              onClick={() => props.marks.setColor(swatch.color)}
            />
          )}
        </For>
      </span>
      <span class={styles.separator} />
      <button
        type="button"
        class={styles.tool}
        title="Deshacer (⌘Z)"
        disabled={!props.marks.shapes().length && !props.marks.textField()}
        onClick={() => props.marks.undo()}
      >
        <ToolIcon>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
        </ToolIcon>
        <span class={styles.toolName}>Deshacer</span>
      </button>
    </div>
  );
}

/** The crosshair cursor in the drawing color (white outline so it shows on any slide), the video page's. */
function crosshair(color: string): string {
  const stroke = encodeURIComponent(color);
  return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${stroke}' stroke-width='2'/></g></svg>") 13 13, crosshair`;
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
export function MarksLayer(props: { marks: SlideMarks; others: OtherMarks[] }): JSX.Element {
  let layer: SVGSVGElement | undefined;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  let textInput: HTMLInputElement | undefined;
  let dragging = false;

  onSettled(() => {
    if (!layer) return;
    const measure = () => {
      const box = layer?.getBoundingClientRect();
      if (box) setSize({ width: box.width, height: box.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layer);
    return () => observer.disconnect();
  });

  const pointAt = (event: PointerEvent): [number, number] => {
    const box = layer?.getBoundingClientRect();
    if (!box?.width || !box.height) return [0, 0];
    return [
      roundCoordinate((event.clientX - box.left) / box.width),
      roundCoordinate((event.clientY - box.top) / box.height),
    ];
  };

  const onPointerDown = (event: PointerEvent): void => {
    const tool = props.marks.tool();
    if (!tool || event.button > 0) return;
    event.preventDefault();
    props.marks.closeText(textInput?.value ?? null); // a text being written stays, like pressing Enter
    const [x, y] = pointAt(event);
    const color = props.marks.color();
    if (tool === "text") {
      props.marks.openText(x, y);
      return;
    }
    const shape: DrawShape =
      tool === "pen" ? { tool, color, pts: [[x, y]] } : { tool, color, x1: x, y1: y, x2: x, y2: y };
    if (!props.marks.add(shape)) return;
    dragging = true;
    layer?.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    const [x, y] = pointAt(event);
    props.marks.updateLast((shape) =>
      shape.tool === "pen"
        ? shape.pts.length < MAX_POINTS
          ? { ...shape, pts: [...shape.pts, [x, y]] }
          : shape
        : shape.tool === "text"
          ? shape
          : { ...shape, x2: x, y2: y },
    );
  };
  const release = (): void => {
    if (!dragging) return;
    dragging = false;
    const last = props.marks.shapes().at(-1);
    if (!last) return;
    const tooSmall =
      last.tool === "pen"
        ? last.pts.length < 2
        : last.tool !== "text" && Math.abs(last.x2 - last.x1) < MIN_DRAG && Math.abs(last.y2 - last.y1) < MIN_DRAG;
    if (tooSmall) props.marks.removeLast();
  };

  const shapesToPaint = (): DrawShape[] => [
    ...props.others.flatMap((comment) =>
      comment.draw.map((shape) => ({ ...shape, color: shape.color || comment.color || DEFAULT_COLOR }) as DrawShape),
    ),
    ...props.marks.shapes(),
  ];

  return (
    <>
      <svg
        ref={(element) => (layer = element)}
        data-marks-layer=""
        class={`${styles.layer} ${props.marks.tool() ? styles.layerDrawing : ""}`}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${size().width || 1} ${size().height || 1}`}
        style={{ cursor: props.marks.tool() ? crosshair(props.marks.color()) : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        aria-hidden="true"
      >
        <Show when={size().width > 0}>
          <For each={shapesToPaint()}>
            {(shape) => (
              <g>
                <For each={shapeParts(shape, size().width, size().height)}>
                  {(part) => <ShapeElement part={part} />}
                </For>
              </g>
            )}
          </For>
        </Show>
      </svg>
      <Show when={props.marks.textField()}>
        {(field) => (
          <input
            ref={(element) => {
              textInput = element;
              setTimeout(() => element.focus(), 0);
            }}
            class={styles.textField}
            maxlength={MAX_TEXT_LENGTH}
            placeholder="Escribí y Enter"
            autocomplete="off"
            data-lpignore="true"
            data-1p-ignore=""
            style={{
              left: `${Math.min(field().x, 0.98) * 100}%`,
              top: `${field().y * 100}%`,
              color: field().color,
              "border-color": field().color,
            }}
            onKeyDown={(event) => {
              event.stopPropagation(); // letters are not shortcuts while typing
              if (event.key === "Enter") {
                event.preventDefault();
                props.marks.closeText(event.currentTarget.value);
              } else if (event.key === "Escape") {
                event.preventDefault();
                props.marks.closeText(null);
              }
            }}
            onBlur={(event) => {
              const text = event.currentTarget.value;
              setTimeout(() => props.marks.closeText(text), 0);
            }}
          />
        )}
      </Show>
    </>
  );
}
