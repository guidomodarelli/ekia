/**
 * Dragging into the variant builder, with the mouse or a finger: a line of the sheet (with the mouse; on the phone it
 * is tapped, so the page still scrolls), a whole video by its strip (with the mouse), or a builder chip to another
 * place. Dropping a chip outside the builder takes it out. A copy of what is dragged follows the pointer and the
 * builder shows where it would land.
 */

/** What is being dragged. */
export type DragSource =
  { kind: "part"; id: string } | { kind: "video"; code: string } | { kind: "chip"; index: number };

/** What the drag needs from the block. */
export interface BuilderDragOptions {
  /** The builder's lane (where things land), if the block has a builder. */
  lane: () => HTMLElement | undefined;
  /** Where it would land now (`null`: outside the builder). */
  setDropIndex: (index: number | null) => void;
  /** Dropped: at `index` of the builder, or outside (`null`). */
  drop: (source: DragSource, index: number | null) => void;
}

/** How far the pointer moves before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 5;
/** How close to the builder still counts as inside. */
const LANE_MARGIN_PX = 14;
/** The copy that follows the pointer: floating over the page, a little tilted, never in the way of the drop. */
const GHOST_STYLE: Partial<CSSStyleDeclaration> = {
  position: "fixed",
  zIndex: "var(--layer-drawer)",
  margin: "0",
  listStyle: "none",
  pointerEvents: "none",
  opacity: "0.95",
  transform: "rotate(-1.5deg)",
};
/** The ghost's shadow: ReUI's for what floats (a Tailwind class, so it follows the theme). */
const GHOST_SHADOW = "shadow-lg";

/** What was pressed: a sheet line, a strip or a chip. */
function sourceOf(target: Element, pointerType: string): { source: DragSource; element: HTMLElement } | null {
  if (target.closest("[data-chip-remove]")) return null;
  const chip = target.closest<HTMLElement>("[data-chip-index]");
  if (chip) return { source: { kind: "chip", index: Number(chip.dataset["chipIndex"]) }, element: chip };
  if (pointerType === "touch") return null;
  const part = target.closest<HTMLElement>("[data-part-id]");
  if (part) return { source: { kind: "part", id: part.dataset["partId"] ?? "" }, element: part };
  const strip = target.closest<HTMLElement>("[data-strip]");
  const row = strip?.closest<HTMLElement>("[data-code]");
  if (strip && row) return { source: { kind: "video", code: row.dataset["code"] ?? "" }, element: strip };
  return null;
}

/**
 * The builder index the pointer is over, or `null` when it is outside.
 *
 * @param lane the builder's lane.
 * @param dragged the chip being moved (it does not count).
 */
function dropIndexAt(lane: HTMLElement, x: number, y: number, dragged: HTMLElement | null): number | null {
  const box = lane.getBoundingClientRect();
  if (
    x < box.left - LANE_MARGIN_PX ||
    x > box.right + LANE_MARGIN_PX ||
    y < box.top - LANE_MARGIN_PX ||
    y > box.bottom + LANE_MARGIN_PX
  )
    return null;
  const chips = [...lane.querySelectorAll<HTMLElement>("[data-chip-index]")].filter((chip) => chip !== dragged);
  for (let index = 0; index < chips.length; index++) {
    const rect = (chips[index] as HTMLElement).getBoundingClientRect();
    if (y < rect.top - 3 || (y <= rect.bottom + 3 && x < rect.left + rect.width / 2)) return index;
  }
  return chips.length;
}

/**
 * Listens on a block for presses that start a drag. Call the returned function to stop.
 *
 * @param block the block (sheet, builder and video list).
 * @param options the builder and what to do on drop.
 * @returns the cleanup.
 */
export function listenForDrags(block: HTMLElement, options: BuilderDragOptions): () => void {
  let pressed: {
    source: DragSource;
    element: HTMLElement;
    pointerId: number;
    x: number;
    y: number;
    ghost: HTMLElement | null;
    dx: number;
    dy: number;
  } | null = null;

  const start = () => {
    if (!pressed) return;
    const rect = pressed.element.getBoundingClientRect();
    const ghost = pressed.element.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("data-chip-index");
    ghost.removeAttribute("data-part-id");
    ghost.setAttribute("aria-hidden", "true");
    ghost.dataset["ghost"] = "";
    ghost.classList.add(GHOST_SHADOW);
    Object.assign(ghost.style, GHOST_STYLE, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
    });
    document.body.append(ghost);
    document.body.dataset["dragging"] = "";
    if (pressed.source.kind === "chip") pressed.element.dataset["lifted"] = "";
    Object.assign(pressed, { ghost, dx: pressed.x - rect.left, dy: pressed.y - rect.top });
  };
  const finish = (event: PointerEvent, cancelled: boolean) => {
    if (!pressed || event.pointerId !== pressed.pointerId) return;
    const current = pressed;
    pressed = null;
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", onCancel);
    if (!current.ghost) return; // a tap: the click does the rest
    current.ghost.remove();
    delete current.element.dataset["lifted"];
    delete document.body.dataset["dragging"];
    document.body.dataset["justDragged"] = "";
    setTimeout(() => delete document.body.dataset["justDragged"], 0);
    const lane = options.lane();
    const index =
      cancelled || !lane
        ? null
        : dropIndexAt(lane, event.clientX, event.clientY, current.source.kind === "chip" ? current.element : null);
    options.setDropIndex(null);
    if (cancelled && current.source.kind === "chip") return;
    options.drop(current.source, index);
  };
  const onMove = (event: PointerEvent) => {
    if (!pressed || event.pointerId !== pressed.pointerId) return;
    if (!pressed.ghost) {
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_THRESHOLD_PX) return;
      start();
    }
    event.preventDefault();
    if (!pressed.ghost) return;
    pressed.ghost.style.left = `${event.clientX - pressed.dx}px`;
    pressed.ghost.style.top = `${event.clientY - pressed.dy}px`;
    const lane = options.lane();
    options.setDropIndex(
      lane
        ? dropIndexAt(lane, event.clientX, event.clientY, pressed.source.kind === "chip" ? pressed.element : null)
        : null,
    );
  };
  const onUp = (event: PointerEvent) => finish(event, false);
  const onCancel = (event: PointerEvent) => finish(event, true);
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || !options.lane()) return;
    const found = sourceOf(event.target as Element, event.pointerType);
    if (!found) return;
    pressed = { ...found, pointerId: event.pointerId, x: event.clientX, y: event.clientY, ghost: null, dx: 0, dy: 0 };
    addEventListener("pointermove", onMove, { passive: false });
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onCancel);
  };
  block.addEventListener("pointerdown", onDown);
  return () => {
    block.removeEventListener("pointerdown", onDown);
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", onCancel);
    pressed?.ghost?.remove();
  };
}
