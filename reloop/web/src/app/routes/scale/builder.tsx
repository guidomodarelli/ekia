/**
 * «Armá una variante»: the lines of the sheet are tapped or dragged here and reordered by dragging. «Ver cómo queda»
 * plays it at once, jumping through the edited versions (nothing is rendered); the check under it says whether it
 * makes sense, what is repeated and what Claude has to make; «Generar con Claude» sends it to the queue and
 * «Copiar para Claude» copies it for a chat. Pieces of other contents come from «Importar de otro contenido».
 */
import { CUTS_ONLY, GENERATE_VIDEO, pieceLabel } from "../../../comun/scale-labels.ts";
import { useRef, useState, type Ref } from "react";
import { cn } from "cn";
import { X } from "lucide-react";
import { Badge, type BadgeProps } from "../../../ui/badge.tsx";
import { Button, IconButton } from "../../../ui/button.tsx";
import { SelectField, type SelectOption } from "../../../ui/fields.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { SheetSource } from "../../api/queries/scale.ts";
import { TurnOnAttentiveButton } from "../../components/turn-on-attentive.tsx";
import { copyToClipboard } from "./clipboard.ts";
import { pieceStyle } from "./piece-colors.ts";
import { PieceTip } from "./piece-tooltip.tsx";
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
import { COPIED_MS, COPY_REFUSED, ChatLink, CloseBadge, CopyJobButton, FromBadge } from "./video-row.tsx";

/** The symbol of each kind of check. */
const CHECK_MARKS: Record<Check["kind"], string> = { ok: "✓", ojo: "!", dup: "=", claude: "✦", info: "i" };
/** The text color and the mark's badge of each kind of check. */
const CHECK_LOOKS: Record<Check["kind"], { text: string; mark: BadgeProps["variant"] }> = {
  ok: { text: "text-success-foreground", mark: "success" },
  ojo: { text: "text-warning-foreground", mark: "warning" },
  info: { text: "text-primary", mark: "default" },
  dup: { text: "text-destructive-foreground", mark: "destructive" },
  claude: { text: "text-warning-foreground", mark: "warning" },
};

/** Why «Generar con Claude» goes to Claude by hand, or to the automatic render. */
export const RENDER_BY_HAND =
  "Tiene notas, escenas nuevas o partes de otro contenido: lo arma Claude y lo deja en Reloop para revisar";
export const RENDER_AUTOMATIC = "Claude arma el video de verdad y lo deja en Reloop para revisar";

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
            CHECK_LOOKS[check.kind].text,
          )}
          data-kind={check.kind}
        >
          <Badge variant={CHECK_LOOKS[check.kind].mark} size="sm" radius="full" className="mt-px" aria-hidden="true">
            {CHECK_MARKS[check.kind]}
          </Badge>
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
      ? `${pieceLabel(piece.id)} de "${piece.imported?.boardName}": ${piece.texto}${item.nota ? ` · Tu nota: ${item.nota}` : ""}`
      : undefined;
  const colored = !item.nuevo && !piece?.falta && !!piece;
  return (
    <PieceTip pieces={piece && !item.nuevo && !imported ? [piece] : []}>
      <li
        className={cn(
          "inline-flex max-w-full cursor-grab touch-none items-center gap-[5px] rounded-md border-l-3 border-transparent py-[3px] pr-[3px] pl-[7px] text-xs leading-[1.3] select-none data-lifted:opacity-35",
          item.nuevo && "border border-l-3 border-input border-l-foreground bg-background text-foreground",
          piece?.falta &&
            "border border-dashed border-l-3 border-destructive bg-background text-destructive-foreground",
        )}
        style={colored ? pieceStyle(piece.tipo) : undefined}
        data-chip-index={index}
        title={title}
      >
        <b className={cn("flex-none text-[11px] font-medium", item.nuevo && "text-xs font-semibold")}>
          {item.nuevo ? "✦ Escena nueva" : pieceLabel(piece?.id ?? item.id)}
        </b>
        <span className="max-w-[190px] truncate">
          {item.nuevo
            ? `${decimalComma(item.d)} s · ${shortText(item.texto || "sin pedido todavía", 26)}`
            : shortText(piece?.texto ?? "", imported ? 24 : 34)}
        </span>
        {imported && piece?.imported?.boardName ? <FromBadge boardName={piece.imported.boardName} /> : null}
        {item.nota ? (
          <span className="inline-flex flex-none text-warning-foreground" title={`Tu nota: ${item.nota}`}>
            <NoteIcon />
          </span>
        ) : null}
        <IconButton
          data-chip-remove=""
          size="icon-xs"
          noTooltip
          title="Sacar"
          label={item.nuevo ? "Sacar la escena nueva" : `Sacar ${pieceLabel(piece?.id ?? item.id)}`}
          icon={<X />}
          onClick={onRemove}
        />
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
    { value: "", label: CUTS_ONLY },
    ...scale.styleList.map((style) => ({ value: style.v, label: `Editado · ${style.n}` })),
  ];

  return (
    <section
      ref={boxRef}
      className={cn(
        "relative min-w-0",
        !items.length &&
          "@max-[560px]:grid @max-[560px]:grid-cols-[1fr_auto] @max-[560px]:items-center @max-[560px]:gap-x-1",
      )}
      aria-label="Armá una variante"
      data-builder={source.id}
    >
      <h3 className="m-0 flex flex-wrap items-center gap-[7px] text-sm font-semibold">
        <BuilderIcon />
        Armá una variante
        {items.length ? (
          <>
            <CloseBadge label={closeLabelOf(pieces)} />
            <small className="ml-auto text-[11.5px] font-medium text-muted-foreground">
              {items.length} pieza{items.length > 1 ? "s" : ""} · ≈ {duration} s
            </small>
          </>
        ) : null}
      </h3>
      <ul
        ref={laneRef}
        className={cn(
          "m-0 mt-3 flex min-h-14 list-none flex-wrap content-start gap-[7px] border-y border-dashed border-input px-0.5 py-[9px]",
          !items.length &&
            "@max-[560px]:col-span-full @max-[560px]:mt-1 @max-[560px]:min-h-9 @max-[560px]:border-0 @max-[560px]:py-0",
        )}
        aria-label="Piezas de la variante"
      >
        {lane.map((row) =>
          row.kind === "mark" ? (
            <li key="drop-mark" role="none" className="min-h-[22px] w-[3px] self-stretch rounded-[2px] bg-foreground" />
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
          <li role="none" className="p-1.5 text-[12.5px] leading-[1.45] text-muted-foreground">
            Tocá o arrastrá las piezas de la ficha.
          </li>
        ) : null}
      </ul>
      <div
        className={cn(
          "mt-[13px] flex flex-wrap items-center gap-2",
          !items.length && "@max-[560px]:col-start-2 @max-[560px]:row-start-1 @max-[560px]:mt-0",
        )}
      >
        {items.length ? (
          <>
            {" "}
            <Button variant="secondary" size="sm" onClick={() => scale.setPreviewSource(source.id)}>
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
              <span className="inline-flex" tabIndex={whyNot ? 0 : undefined}>
                <Button
                  variant="default"
                  size="sm"
                  disabled={sending || !!whyNot}
                  onClick={() => void scale.renderDraft(source.id, items, boxRef.current)}
                >
                  <SparkIcon />
                  {GENERATE_VIDEO}
                </Button>
              </span>
            </Tooltip>
            <Button variant="outline" size="sm" onClick={() => void copy()}>
              {copied ? "¡Copiado!" : "Copiar para Claude"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => scale.setDraft(source.id, [])}>
              Vaciar
            </Button>
          </>
        ) : null}
        <Button variant="outline" size="sm" className="sm:ml-auto" onClick={() => scale.setImporterSource(source.id)}>
          <ImportIcon />
          Importar piezas
        </Button>
      </div>
      <Checks checks={checks} />
      {notice ? (
        <Notice tone="success" title="Mandado a Claude." className="col-span-full mt-2.5 mb-0">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {notice.chat?.link ? (
              <ChatLink chat={notice.chat} text="Ir al chat que lo hace" />
            ) : scale.attentive.listening || scale.attentive.working ? (
              "Claude atento lo toma."
            ) : notice.estado === "aclaude" ? (
              <>
                <span>Empieza cuando Claude atento esté prendido.</span>
                <TurnOnAttentiveButton size="sm" />
                <CopyJobButton job={notice} />
              </>
            ) : (
              "Va en la cola."
            )}
          </span>
        </Notice>
      ) : null}
      {sending ? <SendingOverlay text="Mandando a Claude…" /> : null}
    </section>
  );
}
