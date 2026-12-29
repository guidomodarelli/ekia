/** Ubicar una frase en el documento actual antes de ver el resultado. */
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { Check, GripVertical, Plus, Replace } from "lucide-react";
import { cn } from "cn";
import { CHOSEN_FIRST, type Piece, type PieceList, type PiecePlace } from "../../comun/document-pieces.ts";
import { Button } from "../../ui/button.tsx";
import { excerpt } from "./history-model.ts";

const placeKey = (place: PiecePlace) => ("over" in place ? `over:${place.over}` : `before:${place.before}`);

/** Los destinos también son botones para poder elegir con teclado o con un toque. */
export function PlaceField({
  allowBeforeFirst = false,
  list,
  current,
  value,
  onChange,
}: {
  list: PieceList;
  allowBeforeFirst?: boolean;
  current: readonly Piece[];
  value: PiecePlace | null;
  onChange: (place: PiecePlace) => void;
}) {
  const field = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Keep both the handle and the last destination clear of the sticky preview actions.
    field.current?.scrollIntoView?.({ block: "center" });
  }, []);
  const dragging = useRef(false);
  const [over, setOver] = useState<string | null>(null);
  const finish = () => {
    dragging.current = false;
    setOver(null);
  };
  function destination(place: PiecePlace, label: string, text?: string) {
    const key = placeKey(place);
    const selected = !!value && placeKey(value) === key;
    const active = over === key;
    const insert = "before" in place;
    const Icon = selected ? Check : insert ? Plus : Replace;
    return (
      <Button
        variant="ghost"
        size="sm"
        aria-label={label}
        aria-pressed={selected}
        className={cn(
          "w-full min-w-0 justify-start gap-2 px-2 text-left text-sm font-normal whitespace-normal focus-visible:ring-inset [&>*]:pointer-events-none",
          insert ? "h-7 text-xs after:h-px after:flex-1 after:bg-border pointer-coarse:h-10" : "h-auto min-h-9 py-1.5",
          active || selected
            ? "bg-primary/10 text-primary after:bg-primary hover:bg-primary/10 hover:text-primary"
            : "text-muted-foreground",
        )}
        onClick={() => onChange(place)}
        onDragOver={(event) => {
          if (!dragging.current) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setOver(key);
        }}
        onDragLeave={() => setOver(null)}
        onDrop={(event) => {
          if (!dragging.current) return;
          event.preventDefault();
          finish();
          onChange(place);
        }}
      >
        <Icon aria-hidden="true" />
        {insert ? (
          place.before === current.length ? (
            "Al final"
          ) : (
            "Insertar acá"
          )
        ) : (
          <span className="min-w-0 wrap-anywhere">
            <span className="font-medium">Reemplazar</span> · {text}
          </span>
        )}
      </Button>
    );
  }
  return (
    <div ref={field} role="group" aria-label="Ubicación de la frase" className="grid min-w-0 gap-1">
      <div
        draggable
        onDragStart={(event) => {
          dragging.current = true;
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", "");
        }}
        onDragEnd={finish}
        className="flex cursor-grab items-center gap-1.5 text-sm font-medium select-none active:cursor-grabbing"
      >
        <GripVertical aria-hidden="true" className="size-4 shrink-0 pointer-coarse:hidden" />
        <span>
          <span className="pointer-coarse:hidden">Arrastrá desde acá o elegí un lugar</span>
          <span className="pointer-fine:hidden">Elegí un lugar</span>
        </span>
      </div>
      <div className="max-h-[min(32svh,18rem)] min-w-0 overflow-y-auto overscroll-contain py-1">
        {current.map((piece, index) => (
          <Fragment key={index}>
            {index === 0 && !allowBeforeFirst && CHOSEN_FIRST.has(list)
              ? null
              : destination({ before: index }, `Antes de «${excerpt(piece.text)}»`)}
            {destination(
              { over: index },
              `En lugar de «${excerpt(piece.text)}»`,
              piece.text.replaceAll(/[\uE000\uE001]/g, ""),
            )}
          </Fragment>
        ))}
        {destination({ before: current.length }, "Al final")}
      </div>
    </div>
  );
}
