/** Drag the grip or use its label to reorder with a keyboard or a tap. */
import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical } from "lucide-react";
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

/** The row receives drops, but only the grip initiates a move. */
export function OptionBlock({
  order,
  index,
  children,
  className,
}: OptionPosition & { children: ReactNode; className: string }) {
  const element = useRef<HTMLElement | null>(null);
  const kind = order?.kind;
  useEffect(() => {
    const row = element.current;
    const handle = row?.querySelector<HTMLElement>("[data-option-grip]");
    if (!row || !kind || !handle) return;
    return bindReorderItem({ element: row, handle, id: index, kind, axis: "vertical" });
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
          "relative rounded-sm hover:bg-muted/40 data-[drop-edge]:before:pointer-events-none data-[drop-edge]:before:absolute data-[drop-edge]:before:inset-x-0 data-[drop-edge]:before:h-0.5 data-[drop-edge]:before:rounded-full data-[drop-edge]:before:bg-primary data-[drop-edge=top]:before:-top-1.5 data-[drop-edge=bottom]:before:-bottom-1.5",
      )}
    >
      {children}
    </Tag>
  );
}

/** A visible alternative for touch and keyboard. */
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
    <div className="flex items-center gap-1">
      <span
        data-option-grip=""
        aria-hidden="true"
        title={`Arrastrar ${phrase} ${index + 1}`}
        className="grid size-5 shrink-0 cursor-grab place-items-center text-muted-foreground select-none active:cursor-grabbing"
      >
        <GripVertical className="pointer-events-none size-4" />
      </span>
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
    </div>
  );
}
