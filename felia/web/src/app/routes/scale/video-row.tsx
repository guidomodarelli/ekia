/**
 * One video of a sheet's list, as a row: its state dot, name, labels (Anuncio / Reel, Crudo cortado / Editado · …),
 * duration and state («Para revisar», «Renderizando», «Espera a Claude», «No salió», «Revisar →»), its color strip
 * and, when opened, what each piece says and its actions. The same row is a board video or a variant sent to
 * render.
 */
import { For, Show, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { BoardVideo } from "../../api/queries/scale.ts";
import { copyToClipboard } from "./clipboard.ts";
import { PIECE_COLORS, groupColor } from "./piece-colors.ts";
import { tipFor } from "./piece-tooltip.tsx";
import { NoteIcon, SparkIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import {
  CLOSE_LABELS,
  REVIEW_STATES,
  closeLabelOf,
  copyTextForJob,
  decimalComma,
  editingLabel,
  editingOf,
  jobActive,
  jobMessage,
  jobOfVideo,
  mmss,
  piecesOf,
  reviewStateOf,
  shortText,
  shortWhen,
  sourceById,
  stripBlocks,
  textForClaude,
  videoBadge,
  videoDuration,
  type CloseLabel,
  type Editing,
  type KitJob,
  type ListedVideo,
  type Piece,
} from "./scale-model.ts";
import styles from "./video-row.module.css";

/** «Crudo cortado» / «Editado · Reel» (with how many, under the sheet). */
export function EditingLabel(props: { editing: Editing; count?: number }): JSX.Element {
  const scale = useScale();
  const label = () => editingLabel(props.editing, scale.styleList());
  return (
    <span class={[styles.editing, { [styles.cuts as string]: props.editing.modo === "cortes" }]} title={label().title}>
      {label().text}
      {props.count ? ` · ${props.count}` : ""}
    </span>
  );
}

/** «Anuncio» / «Reel» / «Sin cierre», from what the closing says. */
export function CloseBadge(props: { label: CloseLabel }): JSX.Element {
  return (
    <span class={styles.badge} data-label={props.label} title={CLOSE_LABELS[props.label].title}>
      {CLOSE_LABELS[props.label].name}
    </span>
  );
}

/** The campaigns' colors (the stores' boards). */
const CAMPAIGN_COLORS: Record<string, [string, string]> = {
  ABO: ["#eeecfd", "#321fad"],
  CBO: ["#e0e7ff", "#3730a3"],
  Tibio: ["#E2E8F0", "#1E293B"],
  Caliente: ["#FFE4E6", "#9F1239"],
};

/** A link to the Claude chat doing a request. */
export function ChatLink(props: { chat: KitJob["chat"]; text?: string }): JSX.Element {
  return (
    <Show when={props.chat?.link ? props.chat : null}>
      {(chat) => (
        <a
          class={styles.chat}
          href={chat().link}
          title={
            chat().nombre
              ? `Lo está haciendo el chat "${chat().nombre}"`
              : "Abrir el chat de Claude que lo está haciendo"
          }
        >
          {props.text ?? (chat().nombre ? `Ir al chat "${shortText(chat().nombre, 26)}"` : "Ir al chat")} →
        </a>
      )}
    </Show>
  );
}

/** A video's color strip: hooks, the body together, the closings. */
export function Strip(props: { pieces: readonly Piece[]; draggable?: boolean }): JSX.Element {
  const blocks = createMemo(() => stripBlocks(props.pieces));
  return (
    <div class={styles.strip} data-strip={props.draggable ? "" : undefined}>
      <For each={blocks()}>
        {(block) => (
          <i
            ref={tipFor(() => block.pieces)}
            class={styles.block}
            data-mark={block.mark ?? block.kind}
            style={{
              flex: block.flex.toFixed(1),
              ...(block.mark || block.kind === "nuevo"
                ? {}
                : { background: PIECE_COLORS[block.type].background, color: PIECE_COLORS[block.type].text }),
            }}
          >
            {block.prefix}
            {block.mark === "ganador" ? "Hook ganador" : block.label}
          </i>
        )}
      </For>
    </div>
  );
}

/** The name of a piece's line in a video's detail. */
function lineName(piece: Piece): string {
  if (piece.winner) return "Hook ganador";
  if (piece.id.startsWith("H")) return `Hook ${piece.id.slice(1)}`;
  const names: Partial<Record<Piece["tipo"], string>> = {
    cuerpo: "Cuerpo",
    oferta: "Oferta",
    ext: "Cierre ext.",
    rmk: "Ya lo vio",
    pausa: "Acción",
  };
  if (piece.tipo === "cta") return piece.id === "WEB" ? "Web" : "CTA";
  return names[piece.tipo] ?? piece.id;
}

/** What each piece of a video says, one under the other. */
export function PieceLines(props: { pieces: readonly Piece[] }): JSX.Element {
  return (
    <ol class={styles.lines}>
      <For each={props.pieces}>
        {(piece) => {
          const myNote = () =>
            piece.myNote ? (
              <span class={styles.myNote}>
                <NoteIcon />
                <span>Tu nota: {piece.myNote}</span>
              </span>
            ) : null;
          if (piece.isNew)
            return (
              <li class={[styles.line, styles.newLine]}>
                <span class={styles.lineKey}>
                  Escena nueva<em>{decimalComma(piece.d)} s</em>
                </span>
                <span>
                  {piece.texto || "(sin pedido)"}
                  <span class={styles.lineNote}>
                    Música: {piece.musica ? "sí" : "no"} · Efectos de sonido: {piece.sfx ? "sí" : "no"}
                  </span>
                  {myNote()}
                </span>
              </li>
            );
          const colors = PIECE_COLORS[piece.tipo];
          const when = piece.imported
            ? `${decimalComma(piece.d)} s`
            : piece.falta
              ? piece.grabada
                ? "sin editar"
                : "falta"
              : piece.winner
                ? "a definir"
                : piece.t
                  ? `${mmss(piece.t[0])}–${mmss(piece.t[1])}`
                  : "";
          return (
            <li
              class={[styles.line, { [styles.missingLine as string]: !!(piece.falta || piece.winner) }]}
              style={piece.falta || piece.winner ? {} : { background: colors.background }}
            >
              <span class={styles.lineKey} style={{ color: colors.text }}>
                {piece.imported ? piece.id : lineName(piece)}
                <em>{when}</em>
              </span>
              <span>
                {piece.texto}
                <Show when={piece.imported}>
                  {(imported) => (
                    <span class={styles.from} title="Viene de otro contenido">
                      ↗ {imported().boardName}
                    </span>
                  )}
                </Show>
                <Show when={piece.nota}>
                  <span class={styles.lineNote}>{piece.nota}</span>
                </Show>
                {myNote()}
              </span>
            </li>
          );
        }}
      </For>
    </ol>
  );
}

/** A state chip of the row. */
function Tag(props: {
  kind: "state" | "render" | "claude" | "error";
  title?: string;
  children: JSX.Element;
  style?: JSX.CSSProperties;
}) {
  return (
    <span class={styles.tag} data-kind={props.kind} title={props.title} style={props.style}>
      {props.children}
    </span>
  );
}

/** A small button of the detail («Reintentar», «Descartar», «Copiar para Claude»…). */
function DetailButton(props: { onClick: () => void; title?: string; children: JSX.Element }): JSX.Element {
  return (
    <button
      type="button"
      class={styles.action}
      title={props.title}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick();
      }}
    >
      {props.children}
    </button>
  );
}

/** «Copiar para Claude» of a queued request, that says «¡Copiado!» for a moment. */
export function CopyJobButton(props: { job: KitJob }): JSX.Element {
  const scale = useScale();
  const [copied, setCopied] = createSignal(false);
  return (
    <DetailButton
      onClick={() => {
        const boardId = scale.projectId() ?? "";
        void copyToClipboard(copyTextForJob(boardId, props.job)).then((ok) => {
          if (!ok) return scale.toaster.error("El navegador no dejó copiar: seleccioná el texto a mano");
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {copied() ? "¡Copiado!" : "Copiar para Claude"}
    </DetailButton>
  );
}

/** The actions of a request: copy it for Claude, retry it, discard it. */
function JobActions(props: { job: KitJob }): JSX.Element {
  const scale = useScale();
  return (
    <>
      <Show when={props.job.estado === "aclaude"}>
        <CopyJobButton job={props.job} />
      </Show>
      <Show when={props.job.estado === "error"}>
        <DetailButton onClick={() => void scale.jobAction(props.job.id, "reintentar")}>Reintentar</DetailButton>
      </Show>
      <Show
        when={!props.job.vid}
        fallback={
          <DetailButton
            title="Saca la tarjeta de acá; el video sigue en Felia"
            onClick={() => void scale.jobAction(props.job.id, "borrar")}
          >
            Sacar de acá
          </DetailButton>
        }
      >
        <DetailButton onClick={() => void scale.jobAction(props.job.id, "borrar")}>Descartar</DetailButton>
      </Show>
    </>
  );
}

/**
 * A row of the list.
 *
 * @param props the video (a board video or a variant sent).
 * @returns the row.
 */
export function VideoRow(props: { video: ListedVideo }): JSX.Element {
  const scale = useScale();
  const data = () => scale.data();
  const code = () => props.video.code;
  const pieces = createMemo(() => {
    const current = data();
    return current ? piecesOf(current.board, props.video) : [];
  });
  const felia = createMemo(() => data()?.felia[code()]);
  const job = createMemo((): KitJob | null => {
    const current = data();
    if (!current) return null;
    if (props.video.job) return current.jobs.find((candidate) => candidate.id === props.video.job?.id) ?? null;
    return props.video.vid ? null : jobOfVideo(current.jobs, code());
  });
  const isJobRow = () => !!props.video.job;
  const state = createMemo(() => reviewStateOf(felia()));
  const open = () => scale.expanded() === code();
  const source = createMemo(() => {
    const current = data();
    return current ? sourceById(current.board, props.video.fuente) : undefined;
  });
  const name = () => (isJobRow() ? props.video.nombre || code() : props.video.nombre || felia()?.title || code());
  const editing = createMemo(() => {
    const current = data();
    return current ? editingOf(current, props.video, scale.styleList()) : null;
  });
  const badge = createMemo(() =>
    isJobRow() ? { label: closeLabelOf(pieces()) } : videoBadge(props.video as BoardVideo, pieces()),
  );

  /** The dot and the state on the right. */
  const look = createMemo((): { dot: string; dotKind?: string; tag: JSX.Element } => {
    const current = job();
    const video = felia();
    const colors = REVIEW_STATES[state()];
    if (current && current.estado === "aclaude")
      return {
        dot: "",
        dotKind: "claude",
        tag: (
          <Tag kind="claude" title={textForClaude(current, scale.attentive())}>
            <SparkIcon size={12} />
            Espera a Claude
          </Tag>
        ),
      };
    if (current && jobActive(current))
      return {
        dot: "",
        dotKind: "rendering",
        tag: (
          <Tag
            kind="render"
            title={
              current.estado === "pendiente" ? "En cola: Claude lo arma en cuanto pueda" : "Claude lo está renderizando"
            }
          >
            Renderizando
          </Tag>
        ),
      };
    if (current && current.estado === "error" && (isJobRow() || !video))
      return {
        dot: "#E11D48",
        tag: (
          <Tag kind="error" title={current.error || "No se pudo renderizar"}>
            No salió
          </Tag>
        ),
      };
    if (isJobRow() && current?.vid) {
      const text = state() === "ok" ? "Aprobado" : state() === "redo" ? "Para rehacer" : "Revisar →";
      return {
        dot: colors.color,
        tag: (
          <a
            class={styles.tag}
            data-kind="state"
            style={{ background: colors.background, color: colors.text }}
            href={`/v/${current.vid}`}
            target="_blank"
            title="Abrir el video en la biblioteca de Felia"
          >
            {text}
          </a>
        ),
      };
    }
    if (current?.vid && video && state() === "rev")
      return {
        dot: colors.color,
        tag: (
          <a
            class={styles.tag}
            data-kind="state"
            style={{ background: colors.background, color: colors.text }}
            href={`/v/${video.vid}`}
            target="_blank"
            title="Abrir el video en la biblioteca de Felia"
          >
            Revisar →
          </a>
        ),
      };
    const versions =
      video?.iter && !props.video.vid
        ? ` · ${code().split("_").pop()}.${video.iter}`
        : video && video.versiones > 1
          ? ` · ${video.versiones} versiones`
          : "";
    return {
      dot: colors.color,
      tag: (
        <Tag kind="state" style={{ background: colors.background, color: colors.text }}>
          {colors.label}
          {versions}
        </Tag>
      ),
    };
  });

  const toggle = () => scale.setExpanded(open() ? null : code());
  const dotColor = () => groupColor(data()?.board.grupos ?? [], props.video.grupo);

  return (
    <li
      class={[styles.row, { [styles.open as string]: open(), [styles.jobRow as string]: isJobRow() || !!job() }]}
      aria-label={name()}
      data-code={code()}
      data-group-color={dotColor()}
      style={{ visibility: props.video.job && scale.hiddenJob() === props.video.job.id ? "hidden" : undefined }}
      onMouseEnter={() => scale.setHighlighted(code())}
      onMouseLeave={() => scale.setHighlighted(null)}
      onClick={(event) => {
        // the row opens from anywhere but its links and buttons (and not right after dragging its strip)
        if ((event.target as Element).closest("a,button,select") || document.body.dataset["justDragged"] !== undefined)
          return;
        toggle();
      }}
    >
      <div class={styles.top}>
        <i
          class={styles.dot}
          data-kind={look().dotKind}
          style={look().dot ? { background: look().dot } : undefined}
          aria-hidden="true"
        />
        <button
          type="button"
          class={styles.name}
          aria-expanded={open() ? "true" : "false"}
          title={felia()?.title ?? name()}
          onClick={toggle}
        >
          {name()}
        </button>
        <Show when={"label" in badge() ? (badge() as { label: CloseLabel }).label : null}>
          {(label) => <CloseBadge label={label()} />}
        </Show>
        <Show when={"campaign" in badge() ? (badge() as { campaign: string }).campaign : null}>
          {(campaign) => (
            <span
              class={styles.badge}
              style={{
                background: (CAMPAIGN_COLORS[campaign()] ?? ["#e4e3ee", "#4b4a59"])[0],
                color: (CAMPAIGN_COLORS[campaign()] ?? ["#e4e3ee", "#4b4a59"])[1],
              }}
            >
              {campaign()}
            </span>
          )}
        </Show>
        <Show when={editing()}>{(value) => <EditingLabel editing={value()} />}</Show>
        <Show when={props.video.combo}>
          <span
            class={styles.badge}
            style={{ background: PIECE_COLORS.hook.background, color: PIECE_COLORS.hook.text }}
          >
            2 hooks
          </span>
        </Show>
        <span class={styles.duration}>~{videoDuration(props.video, pieces())} s</span>
        <Show when={job() && jobActive(job()) ? job() : null}>
          {(current) => <ChatLink chat={current().chat} text="Ir al chat" />}
        </Show>
        <span class={styles.tagPlace}>{look().tag}</span>
      </div>
      <Strip pieces={pieces()} draggable={!!source()?.versiones} />
      <Show when={open()}>
        <div class={styles.detail}>
          <PieceLines pieces={pieces()} />
          <Show when={!isJobRow() && props.video.nota}>
            <p class={styles.note}>{props.video.nota}</p>
          </Show>
          <Show when={job() && jobMessage(job() as KitJob, scale.attentive())}>
            <p class={styles.note}>{jobMessage(job() as KitJob, scale.attentive())}</p>
          </Show>
          <div class={styles.actions}>
            <Show when={isJobRow() ? job()?.vid : felia()?.vid}>
              {(vid) => (
                <a class={styles.action} href={`/v/${vid()}`} target="_blank">
                  Abrir en Felia
                </a>
              )}
            </Show>
            <Show when={source()?.versiones}>
              <DetailButton onClick={() => scale.openInBuilder(code())}>Abrir en el armador</DetailButton>
              <DetailButton
                title="Claude lo hace con otro estilo, con el mismo crudo: sale como un video nuevo"
                onClick={() => void scale.otherStyleForVideo(code())}
              >
                Otro estilo
              </DetailButton>
            </Show>
            <Show when={job()}>{(current) => <JobActions job={current()} />}</Show>
            <span class={styles.meta}>
              <Show
                when={felia()}
                fallback={
                  isJobRow()
                    ? `Pedido ${shortWhen(job()?.creado)}`
                    : source()?.versiones
                      ? "Todavía no está hecha: abrila en el armador para verla al instante."
                      : `Todavía no está en Felia. Los tiempos son del crudo ${source()?.archivo ?? ""}.`
                }
              >
                {(video) =>
                  `${video().title ?? ""} · ${video().comments ?? 0} comentario${video().comments === 1 ? "" : "s"}` +
                  (video().versiones > 1 ? ` · ${video().versiones} versiones` : "")
                }
              </Show>
            </span>
          </div>
        </div>
      </Show>
    </li>
  );
}
