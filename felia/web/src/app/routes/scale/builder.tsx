/**
 * «Armá una variante»: the lines of the sheet are tapped or dragged here and reordered by dragging. «Ver cómo queda»
 * plays it at once, jumping through the edited versions (nothing is rendered); the check under it says whether it
 * makes sense, what is repeated and what Claude has to make; «Renderizar con Claude» sends it to the queue and
 * «Copiar para Claude» copies it for a chat. Pieces of other contents come from «Importar de otro contenido».
 */
import { useRef, useState, type Ref } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { SelectField, type SelectOption } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { SheetSource } from "../../api/queries/scale.ts";
import { copyToClipboard } from "./clipboard.ts";
import { pieceStyle } from "./piece-colors.ts";
import { PieceTip } from "./piece-tooltip.tsx";
import { FROM_PILL } from "./scale-classes.ts";
import { BuilderIcon, ImportIcon, NoteIcon, SparkIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import {
  closeLabelOf,
  decimalComma,
  draftDuration,
  isImported,
  needsManualWork,
  pieceOfItem,
  recipeText,
  shortText,
  verify,
  whyNotRenderable,
  type Check,
  type DraftItem,
  type Piece,
} from "./scale-model.ts";
import { AS_ALWAYS } from "./scale-storage.ts";
import { SendingOverlay } from "./sending-overlay.tsx";
import { COPIED_MS, COPY_REFUSED, ChatLink, CloseBadge, CopyJobButton } from "./video-row.tsx";

/** The symbol of each kind of check. */
const CHECK_MARKS: Record<Check["kind"], string> = { ok: "✓", ojo: "!", dup: "=", claude: "✦", info: "i" };
/** The text and mark colors of each kind of check. */
const CHECK_COLORS: Record<Check["kind"], { text: string; mark: string }> = {
  ok: { text: "text-[#166534]", mark: "bg-success" },
  ojo: { text: "text-[#92400e]", mark: "bg-warning" },
  info: { text: "text-[#321fad]", mark: "bg-brand" },
  dup: { text: "text-[#9f1239]", mark: "bg-[#e11d48]" },
  claude: { text: "text-gold-ink", mark: "bg-gold-strong" },
};

/** Why «Renderizar con Claude» goes to Claude by hand, or to the automatic render. */
export const RENDER_BY_HAND =
  "Tiene notas, escenas nuevas o partes de otro contenido: lo arma Claude y lo deja en Felia para revisar";
export const RENDER_AUTOMATIC = "Claude arma el video de verdad y lo deja en Felia para revisar";

/** The builder's (and the preview's) check, one line per finding. */
export function Checks({ checks }: { checks: readonly Check[] }) {
  if (!checks.length) return null;
  return (
    <ul className="m-0 mt-3 flex list-none flex-col gap-0.5 p-0">
      {checks.map((check, index) => (
        <li
          key={`${check.kind}-${index}`}
          className={cn(
            "flex items-start gap-2 py-[5px] text-[12.5px] leading-[1.45] [overflow-wrap:anywhere]",
            CHECK_COLORS[check.kind].text,
          )}
          data-kind={check.kind}
        >
          <i
            aria-hidden="true"
            className={cn(
              "mt-px inline-flex size-[15px] flex-none items-center justify-center rounded-full text-[10px] font-bold text-white not-italic",
              CHECK_COLORS[check.kind].mark,
            )}
          >
            {CHECK_MARKS[check.kind]}
          </i>
          <span>
            {check.text}
            {check.link ? (
              <>
                {" "}
                <a
                  href={`/v/${check.link}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold whitespace-nowrap text-inherit underline"
                >
                  Ver el video
                </a>
              </>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One chip of the builder: a piece of this sheet, another content's piece or a new scene. */
function Chip({
  item,
  piece,
  index,
  onRemove,
}: {
  item: DraftItem;
  piece: Piece | null;
  index: number;
  onRemove: () => void;
}) {
  const scale = useScale();
  const imported = isImported(item, scale.projectId ?? "");
  const title = item.nuevo
    ? `Escena nueva · ${decimalComma(item.d)} s · ${item.texto || "sin pedido todavía"}`
    : piece && imported
      ? `${piece.id} de "${piece.imported?.boardName}": ${piece.texto}${item.nota ? ` · Tu nota: ${item.nota}` : ""}`
      : undefined;
  const colored = !item.nuevo && !piece?.falta && !!piece;
  return (
    <PieceTip pieces={piece && !item.nuevo && !imported ? [piece] : []}>
      <li
        className={cn(
          "inline-flex max-w-full cursor-grab touch-none items-center gap-[5px] rounded-md border-l-3 border-transparent py-[3px] pr-[3px] pl-[7px] text-xs leading-[1.3] select-none data-lifted:opacity-35",
          item.nuevo && "border border-l-3 border-[#bfbecf] border-l-ink bg-white text-ink",
          piece?.falta && "border border-dashed border-l-3 border-record bg-white text-status-rejected-foreground",
        )}
        style={colored ? pieceStyle(piece.tipo) : undefined}
        data-chip-index={index}
        title={title}
      >
        <b className={cn("flex-none text-[11px] font-medium", item.nuevo && "text-xs font-semibold")}>
          {item.nuevo ? "✦ Escena nueva" : (piece?.id ?? item.id)}
        </b>
        <span className="max-w-[190px] truncate">
          {item.nuevo
            ? `${decimalComma(item.d)} s · ${shortText(item.texto || "sin pedido todavía", 26)}`
            : shortText(piece?.texto ?? "", imported ? 24 : 34)}
        </span>
        {imported && piece?.imported?.boardName ? (
          <span className={FROM_PILL}>↗ {piece.imported.boardName}</span>
        ) : null}
        {item.nota ? (
          <span className="inline-flex flex-none text-[#b45309]" title={`Tu nota: ${item.nota}`}>
            <NoteIcon />
          </span>
        ) : null}
        <button
          type="button"
          data-chip-remove=""
          className="cursor-pointer rounded-[4px] border-0 bg-transparent px-1 py-px text-sm leading-none text-inherit opacity-50 hover:bg-ink/8 hover:opacity-100"
          title="Sacar"
          aria-label={item.nuevo ? "Sacar la escena nueva" : `Sacar ${piece?.id ?? item.id}`}
          onClick={onRemove}
        >
          ×
        </button>
      </li>
    </PieceTip>
  );
}

/**
 * The builder of a sheet.
 *
 * @param props the sheet, where a dragged piece would land, and the lane's ref (for the drag).
 * @returns the builder.
 */
export function Builder({
  source,
  dropIndex,
  laneRef,
}: {
  source: SheetSource;
  dropIndex: number | null;
  laneRef: Ref<HTMLUListElement>;
}) {
  const scale = useScale();
  const [copied, setCopied] = useState(false);
  const boxRef = useRef<HTMLElement | null>(null);
  const data = scale.data;
  const items = scale.draftOf(source.id);
  const pieces = data ? items.map((item) => pieceOfItem(data, source, item)) : [];
  const error = scale.builderErrors[source.id];
  const checks: Check[] = [
    ...(error ? [{ kind: "ojo" as const, text: error }] : []),
    ...(data ? verify(data, source, items) : []),
  ];
  const whyNot = data ? whyNotRenderable(data, source, items) : "";
  const sending = scale.sending === source.id;
  const duration = data ? Math.round(draftDuration(data, source, items)) : 0;
  const renderTitle = whyNot || (needsManualWork(items, scale.projectId ?? "") ? RENDER_BY_HAND : RENDER_AUTOMATIC);
  const notice = scale.noticeOf(source.id);
  /** The chips, with a mark where a dragged piece would land. */
  const lane: ({ kind: "chip"; item: DraftItem; piece: Piece | null; index: number } | { kind: "mark" })[] = items.map(
    (item, index) => ({ kind: "chip", item, piece: pieces[index] ?? null, index }),
  );
  if (dropIndex !== null) lane.splice(Math.min(dropIndex, lane.length), 0, { kind: "mark" });
  const remove = (index: number) => {
    const next = [...scale.currentDraftOf(source.id)];
    next.splice(index, 1);
    scale.setDraft(source.id, next);
  };
  const copy = async () => {
    if (!data || !items.length) return;
    const ok = await copyToClipboard(recipeText(data, source, items));
    if (!ok) return notify.error(COPY_REFUSED);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  const styleOptions: SelectOption[] = [
    ...(data?.board.modo ? [] : [{ value: AS_ALWAYS, label: "Como siempre" }]),
    { value: "", label: "Crudo cortado" },
    ...scale.styleList.map((style) => ({ value: style.v, label: `Editado · ${style.n}` })),
  ];

  return (
    <section ref={boxRef} className="relative min-w-0" aria-label="Armá una variante" data-builder={source.id}>
      <h3 className="m-0 flex flex-wrap items-center gap-[7px] text-sm font-semibold">
        <BuilderIcon />
        Armá una variante
        {items.length ? (
          <>
            <CloseBadge label={closeLabelOf(pieces)} />
            <small className="ml-auto text-[11.5px] font-medium text-ink-mute">
              {items.length} pieza{items.length > 1 ? "s" : ""} · ≈ {duration} s
            </small>
          </>
        ) : null}
      </h3>
      <ul
        ref={laneRef}
        className="m-0 mt-3 flex min-h-14 list-none flex-wrap content-start gap-[7px] border-y-[1.5px] border-dashed border-line-strong px-0.5 py-[9px]"
        aria-label="Piezas de la variante"
      >
        {lane.map((row) =>
          row.kind === "mark" ? (
            <li key="drop-mark" role="none" className="min-h-[22px] w-[3px] self-stretch rounded-[2px] bg-ink" />
          ) : (
            <Chip
              key={`chip-${row.index}`}
              item={row.item}
              piece={row.piece}
              index={row.index}
              onRemove={() => remove(row.index)}
            />
          ),
        )}
        {!items.length && dropIndex === null ? (
          <li role="none" className="p-1.5 text-[12.5px] leading-[1.45] text-ink-mute">
            Arrastrá líneas de la ficha hasta acá, o tocalas. Después ordenalas arrastrando.
          </li>
        ) : null}
      </ul>
      <div className="mt-[13px] flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="rounded-lg border-transparent bg-ink font-semibold text-paper hover:border-transparent hover:bg-ink disabled:opacity-30"
          disabled={!items.length}
          onClick={() => scale.setPreviewSource(source.id)}
        >
          ▶ Ver cómo queda
        </Button>
        <Tooltip label="Cómo lo hace Claude: solo cortes, o editado con un estilo">
          <SelectField
            compact
            aria-label="Cómo lo hace Claude"
            className="max-w-[220px]"
            options={styleOptions}
            value={scale.draftStyle(source.id)}
            onValueChange={(value) => scale.setDraftStyle(source.id, value)}
          />
        </Tooltip>
        <Tooltip label={renderTitle}>
          <span className="inline-flex" tabIndex={whyNot || !items.length ? 0 : undefined}>
            <Button
              variant="default"
              size="sm"
              disabled={!items.length || sending || !!whyNot}
              onClick={() => void scale.renderDraft(source.id, items, boxRef.current)}
            >
              <SparkIcon />
              Renderizar con Claude
            </Button>
          </span>
        </Tooltip>
        <Button variant="outline" size="sm" className="rounded-lg" disabled={!items.length} onClick={() => void copy()}>
          {copied ? "¡Copiado!" : "Copiar para Claude"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="rounded-lg"
          disabled={!items.length}
          onClick={() => scale.setDraft(source.id, [])}
        >
          Vaciar
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="rounded-lg sm:ml-auto [&_svg]:text-ink-soft"
          onClick={() => scale.setImporterSource(source.id)}
        >
          <ImportIcon />
          Importar de otro contenido
        </Button>
      </div>
      <Checks checks={checks} />
      {notice ? (
        <p
          className="m-0 mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-l-2 border-success pl-2.5 text-[13px] text-[#166534]"
          role="status"
        >
          <span>✓ Mandado a Claude.</span>
          {notice.chat?.link ? (
            <ChatLink chat={notice.chat} text="Ir al chat que lo hace" />
          ) : scale.attentive.listening || scale.attentive.working ? (
            "Claude atento lo toma."
          ) : notice.estado === "aclaude" ? (
            <>
              <CopyJobButton job={notice} />
              <span>y pegalo en un chat de Claude</span>
            </>
          ) : (
            "Va en la cola."
          )}
        </p>
      ) : null}
      {sending ? <SendingOverlay text="Mandando a Claude…" /> : null}
    </section>
  );
}
