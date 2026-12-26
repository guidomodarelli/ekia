/** Drag the phrase itself or use its label to reorder with a keyboard or a tap. */
import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { cn } from "cn";
import type { ScriptOptionMove } from "../../../server/storage/script-options.ts";
import { Button } from "../../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../../ui/popover.tsx";
import { bindReorderItem, bindReorderList, moveItemBy } from "../../lib/reorder.js";
import { PhraseLabel } from "./script-lines.tsx";

interface OptionOrder {
  kind: string;
  group: ScriptOptionMove["group"];
  count: number;
  move: (from: number, to: number) => void;
}

const indices = (count: number) => Array.from({ length: count }, (_, index) => index);

/** Folded, incomplete and single choices remain ordinary editable lines. */
export function useOptionOrder(
  group: OptionOrder["group"],
  count: number,
  enabled: boolean,
  onMove: (move: ScriptOptionMove) => void,
): OptionOrder | null {
  const kind = useId();
  const active = enabled && count > 1;
  const move = (from: number, to: number) => onMove({ group, from, to });
  const drop = useEffectEvent(move);
  useEffect(() => {
    if (!active) return;
    return bindReorderList({
      kind,
      axis: "vertical",
      getIds: () => indices(count),
      onMove: (from, to) => drop(from, to),
    });
  }, [active, kind, count]);
  return active ? { kind, group, count, move } : null;
}

interface OptionPosition {
  order: OptionOrder | null;
  index: number;
}

/** Exclude action buttons, comment fields and active text selections from the drag gesture. */
export function OptionBlock({
  order,
  index,
  children,
  className,
}: OptionPosition & { children: ReactNode; className: string }) {
  const element = useRef<HTMLElement | null>(null);
  const blocked = useRef(false);
  const kind = order?.kind;
  useEffect(() => {
    const row = element.current;
    if (!row || !kind) return;
    return bindReorderItem({ element: row, id: index, kind, axis: "vertical" });
  }, [kind, index]);
  const Tag = index === 0 ? "li" : "div";
  return (
    <Tag
      ref={(node: HTMLElement | null) => {
        element.current = node;
      }}
      className={cn(
        className,
        order &&
          "relative cursor-grab rounded-sm select-none hover:bg-muted/40 active:cursor-grabbing data-[drop-edge]:before:pointer-events-none data-[drop-edge]:before:absolute data-[drop-edge]:before:inset-x-0 data-[drop-edge]:before:h-0.5 data-[drop-edge]:before:rounded-full data-[drop-edge]:before:bg-primary data-[drop-edge=top]:before:-top-1.5 data-[drop-edge=bottom]:before:-bottom-1.5 [&_[contenteditable]:focus]:cursor-text [&_[contenteditable]:focus]:select-text",
      )}
      onPointerDownCapture={(event) => {
        if (!order || !(event.target instanceof Element)) return;
        const editor = event.target.closest<HTMLElement>("[contenteditable=true]");
        blocked.current =
          !!event.target.closest('button,a,input,textarea,select,[role="button"]') || !!editor?.matches(":focus");
        if (!editor || blocked.current || event.pointerType !== "mouse" || event.button !== 0) return;
        // Chromium le da prioridad a seleccionar texto. Tras un clic, la frase vuelve a ser editable.
        editor.contentEditable = "false";
        const restore = () => {
          editor.contentEditable = "true";
          window.removeEventListener("pointerup", restore, true);
          window.removeEventListener("pointercancel", restore, true);
          window.removeEventListener("blur", restore);
        };
        window.addEventListener("pointerup", restore, true);
        window.addEventListener("pointercancel", restore, true);
        window.addEventListener("blur", restore);
      }}
      onClickCapture={(event) => {
        if (!order || !(event.target instanceof Element)) return;
        const editor = event.target.closest<HTMLElement>("[contenteditable=true]");
        if (!editor || editor.matches(":focus")) return;
        editor.focus({ preventScroll: true });
        const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
        if (caret && editor.contains(caret.offsetNode)) window.getSelection()?.collapse(caret.offsetNode, caret.offset);
      }}
      onDragStartCapture={(event) => {
        if (blocked.current || event.target !== event.currentTarget) event.preventDefault();
      }}
    >
      {children}
    </Tag>
  );
}

/** A visible alternative for touch and keyboard, without a separate drag handle. */
export function OptionLabel({
  order,
  index,
  name,
  detail,
}: OptionPosition & { name: string; detail?: string | undefined }) {
  const label = <PhraseLabel name={name} {...(detail ? { detail } : {})} />;
  if (!order) return label;
  const phrase = order.group === "hook" ? "gancho" : "cierre";
  const shift = (offset: -1 | 1) =>
    moveItemBy({ id: index, offset, getIds: () => indices(order.count), onMove: order.move });
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Ordenar ${phrase} ${index + 1}`}
          data-option-index={`${order.group}-${index}`}
          className="h-auto min-h-5 max-w-full justify-start gap-1 px-0 py-0 text-left text-xs whitespace-normal text-warning-foreground pointer-coarse:min-h-9"
        >
          {label}
          <ChevronDown aria-hidden="true" className="size-3" />
        </Button>
      </MenuTrigger>
      <MenuContent align="start">
        {index > 0 ? (
          <MenuItem onSelect={() => shift(-1)}>
            <ArrowUp aria-hidden="true" />
            Mover arriba
          </MenuItem>
        ) : null}
        {index < order.count - 1 ? (
          <MenuItem onSelect={() => shift(1)}>
            <ArrowDown aria-hidden="true" />
            Mover abajo
          </MenuItem>
        ) : null}
      </MenuContent>
    </Menu>
  );
}
