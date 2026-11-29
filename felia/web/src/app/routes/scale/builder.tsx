/**
 * «Armá una variante»: the lines of the sheet are tapped or dragged here and reordered by dragging. «Ver cómo queda»
 * plays it at once, jumping through the edited versions (nothing is rendered); the check under it says whether it
 * makes sense, what is repeated and what Claude has to make; «Renderizar con Claude» sends it to the queue and
 * «Copiar para Claude» copies it for a chat. Pieces of other contents come from «Importar de otro contenido».
 */
import { For, Show, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { SheetSource } from "../../api/queries/scale.ts";
import { copyToClipboard } from "./clipboard.ts";
import gold from "./gold-button.module.css";
import { pieceStyle } from "./piece-colors.ts";
import { tipFor } from "./piece-tooltip.tsx";
import { BuilderIcon, ImportIcon, Mascot, NoteIcon, SparkIcon } from "./scale-icons.tsx";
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
import { ChatLink, CloseBadge, CopyJobButton } from "./video-row.tsx";
import styles from "./builder.module.css";

/** The symbol of each kind of check. */
const CHECK_MARKS: Record<Check["kind"], string> = { ok: "✓", ojo: "!", dup: "=", claude: "✦", info: "i" };

/** The builder's (and the preview's) check, one line per finding. */
export function Checks(props: { checks: readonly Check[] }): JSX.Element {
  return (
    <Show when={props.checks.length}>
      <ul class={styles.checks}>
        <For each={props.checks}>
          {(check) => (
            <li class={styles.check} data-kind={check.kind}>
              <i aria-hidden="true">{CHECK_MARKS[check.kind]}</i>
              <span>
                {check.text}
                <Show when={check.link}>
                  {(vid) => (
                    <>
                      {" "}
                      <a href={`/v/${vid()}`} target="_blank">
                        Ver el video
                      </a>
                    </>
                  )}
                </Show>
              </span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** One chip of the builder: a piece of this sheet, another content's piece or a new scene. */
function Chip(props: { item: DraftItem; piece: Piece | null; index: number; onRemove: () => void }): JSX.Element {
  const scale = useScale();
  const imported = () => isImported(props.item, scale.projectId() ?? "");
  const title = () => {
    const piece = props.piece;
    if (props.item.nuevo)
      return `Escena nueva · ${decimalComma(props.item.d)} s · ${props.item.texto || "sin pedido todavía"}`;
    if (piece && imported())
      return `${piece.id} de "${piece.imported?.boardName}": ${piece.texto}${props.item.nota ? ` · Tu nota: ${props.item.nota}` : ""}`;
    return undefined;
  };
  return (
    <li
      ref={tipFor(() => (props.piece && !props.item.nuevo && !imported() ? [props.piece] : []))}
      class={[
        styles.chip,
        { [styles.newChip as string]: !!props.item.nuevo, [styles.missingChip as string]: !!props.piece?.falta },
      ]}
      style={props.item.nuevo || props.piece?.falta || !props.piece ? undefined : pieceStyle(props.piece.tipo)}
      data-chip-index={props.index}
      title={title()}
    >
      <b>{props.item.nuevo ? "✦ Escena nueva" : (props.piece?.id ?? props.item.id)}</b>
      <span class={styles.chipText}>
        {props.item.nuevo
          ? `${decimalComma(props.item.d)} s · ${shortText(props.item.texto || "sin pedido todavía", 26)}`
          : shortText(props.piece?.texto ?? "", imported() ? 24 : 34)}
      </span>
      <Show when={imported() ? props.piece?.imported?.boardName : null}>
        {(name) => <span class={styles.from}>↗ {name()}</span>}
      </Show>
      <Show when={props.item.nota}>
        <span class={styles.noteMark} title={`Tu nota: ${props.item.nota}`}>
          <NoteIcon />
        </span>
      </Show>
      <button
        type="button"
        data-chip-remove=""
        class={styles.remove}
        title="Sacar"
        aria-label={props.item.nuevo ? "Sacar la escena nueva" : `Sacar ${props.piece?.id ?? props.item.id}`}
        onClick={() => props.onRemove()}
      >
        ×
      </button>
    </li>
  );
}

/**
 * The builder of a sheet.
 *
 * @param props the sheet, where a dragged piece would land, and the lane's ref (for the drag).
 * @returns the builder.
 */
export function Builder(props: {
  source: SheetSource;
  dropIndex: number | null;
  laneRef: (element: HTMLElement) => void;
}): JSX.Element {
  const scale = useScale();
  const [copied, setCopied] = createSignal(false);
  let boxElement: HTMLElement | undefined;
  const items = createMemo(() => scale.draftOf(props.source.id));
  const pieces = createMemo(() => {
    const current = scale.data();
    return current ? items().map((item) => pieceOfItem(current, props.source, item)) : [];
  });
  const checks = createMemo((): Check[] => {
    const current = scale.data();
    const error = scale.builderErrors()[props.source.id];
    return [
      ...(error ? [{ kind: "ojo" as const, text: error }] : []),
      ...(current ? verify(current, props.source, items()) : []),
    ];
  });
  const whyNot = createMemo(() => {
    const current = scale.data();
    return current ? whyNotRenderable(current, props.source, items()) : "";
  });
  const sending = () => scale.sending() === props.source.id;
  const duration = createMemo(() => {
    const current = scale.data();
    return current ? Math.round(draftDuration(current, props.source, items())) : 0;
  });
  const renderTitle = () =>
    whyNot() ||
    (needsManualWork(items(), scale.projectId() ?? "")
      ? "Tiene notas, escenas nuevas o partes de otro contenido: lo arma Claude y lo deja en Felia para revisar"
      : "Claude arma el video de verdad y lo deja en Felia para revisar");
  const notice = createMemo(() => scale.noticeOf(props.source.id));
  /** The chips, with a mark where a dragged piece would land. */
  const lane = createMemo(() => {
    const rows: ({ kind: "chip"; item: DraftItem; piece: Piece | null; index: number } | { kind: "mark" })[] =
      items().map((item, index) => ({ kind: "chip", item, piece: pieces()[index] ?? null, index }));
    if (props.dropIndex !== null) rows.splice(Math.min(props.dropIndex, rows.length), 0, { kind: "mark" });
    return rows;
  });
  const remove = (index: number) => {
    const next = [...items()];
    next.splice(index, 1);
    scale.setDraft(props.source.id, next);
  };
  const copy = async () => {
    const current = scale.data();
    if (!current || !items().length) return;
    const ok = await copyToClipboard(recipeText(current, props.source, items()));
    if (!ok) return scale.toaster.error("El navegador no dejó copiar: seleccioná el texto a mano");
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <section
      ref={(element) => (boxElement = element)}
      class={styles.builder}
      aria-label="Armá una variante"
      data-builder={props.source.id}
    >
      <h3 class={styles.title}>
        <BuilderIcon />
        Armá una variante
        <Show when={items().length}>
          <CloseBadge label={closeLabelOf(pieces())} />
          <small class={styles.duration}>
            {items().length} pieza{items().length > 1 ? "s" : ""} · ≈ {duration()} s
          </small>
        </Show>
      </h3>
      <ul ref={(element) => props.laneRef(element)} class={styles.lane} aria-label="Piezas de la variante">
        <For each={lane()}>
          {(row) =>
            row.kind === "mark" ? (
              <li role="none" class={styles.mark} />
            ) : (
              <Chip item={row.item} piece={row.piece} index={row.index} onRemove={() => remove(row.index)} />
            )
          }
        </For>
        <Show when={!items().length && props.dropIndex === null}>
          <li role="none" class={styles.empty}>
            Arrastrá líneas de la ficha hasta acá, o tocalas. Después ordenalas arrastrando.
          </li>
        </Show>
      </ul>
      <div class={styles.bar}>
        <button
          type="button"
          class={styles.preview}
          disabled={!items().length}
          onClick={() => scale.setPreviewSource(props.source.id)}
        >
          ▶ Ver cómo queda
        </button>
        <select
          class={styles.style}
          aria-label="Cómo lo hace Claude"
          title="Cómo lo hace Claude: solo cortes, o editado con un estilo"
          value={scale.draftStyle(props.source.id)}
          onChange={(event) => scale.setDraftStyle(props.source.id, event.currentTarget.value)}
        >
          <Show when={!scale.data()?.board.modo}>
            <option value={AS_ALWAYS}>Como siempre</option>
          </Show>
          <option value="">Crudo cortado</option>
          <For each={scale.styleList()}>{(style) => <option value={style.v}>Editado · {style.n}</option>}</For>
        </select>
        <button
          type="button"
          class={gold.gold}
          disabled={!items().length || sending() || !!whyNot()}
          title={renderTitle()}
          onClick={() => void scale.renderDraft(props.source.id, items(), boxElement ?? null)}
        >
          <SparkIcon />
          Renderizar con Claude
        </button>
        <button type="button" class={styles.secondary} disabled={!items().length} onClick={() => void copy()}>
          {copied() ? "¡Copiado!" : "Copiar para Claude"}
        </button>
        <button
          type="button"
          class={styles.secondary}
          disabled={!items().length}
          onClick={() => scale.setDraft(props.source.id, [])}
        >
          Vaciar
        </button>
        <button type="button" class={styles.import} onClick={() => scale.setImporterSource(props.source.id)}>
          <ImportIcon />
          Importar de otro contenido
        </button>
      </div>
      <Checks checks={checks()} />
      <Show when={notice()}>
        {(job) => (
          <p class={styles.notice} role="status">
            <span>✓ Mandado a Claude.</span>
            <Show
              when={job().chat?.link}
              fallback={
                scale.attentive().listening || scale.attentive().working ? (
                  "Claude atento lo toma."
                ) : job().estado === "aclaude" ? (
                  <>
                    <CopyJobButton job={job()} />
                    <span>y pegalo en un chat de Claude</span>
                  </>
                ) : (
                  "Va en la cola."
                )
              }
            >
              <ChatLink chat={job().chat} text="Ir al chat que lo hace" />
            </Show>
          </p>
        )}
      </Show>
      <Show when={sending()}>
        <div class={styles.sending} role="status">
          <Mascot class={styles.mascot} />
          <p>Mandando a Claude…</p>
          <div class={styles.sendingBar}>
            <i />
          </div>
        </div>
      </Show>
    </section>
  );
}
