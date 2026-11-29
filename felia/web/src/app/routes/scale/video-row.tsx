/**
 * One video of a sheet's list, as a row: its state dot, name, labels (Anuncio / Reel, Crudo cortado / Editado · …),
 * duration and state («Para revisar», «Renderizando», «Espera a Claude», «No salió», «Revisar →»), its color strip
 * and, when opened, what each piece says and its actions. The same row is a board video or a variant sent to
 * render.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { BoardVideo } from "../../api/queries/scale.ts";
import { copyToClipboard } from "./clipboard.ts";
import { PIECE_COLORS, groupColor } from "./piece-colors.ts";
import { PieceTip } from "./piece-tooltip.tsx";
import { FROM_PILL, GOLD_SOFT, SMALL_ACTION } from "./scale-classes.ts";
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

/** How long «¡Copiado!» stays. */
export const COPIED_MS = 1400;
/** What the browser says when it does not let the page copy. */
export const COPY_REFUSED = "El navegador no dejó copiar: seleccioná el texto a mano";

/** The look of a label chip (Anuncio, Reel, 2 hooks…). */
const BADGE = "flex-none rounded-[5px] bg-chip px-1.5 py-0.5 text-[10.5px] font-medium tracking-[0.03em] text-ink-mute";
const BADGE_BY_LABEL: Partial<Record<CloseLabel, string>> = {
  anuncio: "bg-[#ccfbf1] text-[#115e59]",
  reel: "bg-[#ede9fe] text-[#5b21b6]",
};

/** «Crudo cortado» / «Editado · Reel» (with how many, under the sheet). */
export function EditingLabel({ editing, count = 0 }: { editing: Editing; count?: number }) {
  const scale = useScale();
  const label = editingLabel(editing, scale.styleList);
  return (
    <span
      title={label.title}
      className={cn(
        "inline-flex flex-none items-center rounded-full border px-[9px] text-[11.5px] leading-[18px] font-medium whitespace-nowrap",
        editing.modo === "cortes"
          ? "border-dashed border-[#b4b2c9] bg-chip text-ink-soft"
          : "border-gold-line-soft bg-linear-to-b from-gold-from to-gold-to text-gold-ink",
      )}
    >
      {label.text}
      {count ? ` · ${count}` : ""}
    </span>
  );
}

/** «Anuncio» / «Reel» / «Sin cierre», from what the closing says. */
export function CloseBadge({ label }: { label: CloseLabel }) {
  return (
    <span className={cn(BADGE, BADGE_BY_LABEL[label])} data-label={label} title={CLOSE_LABELS[label].title}>
      {CLOSE_LABELS[label].name}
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
const CAMPAIGN_FALLBACK: [string, string] = ["#e4e3ee", "#4b4a59"];

/** A link to the Claude chat doing a request. */
export function ChatLink({ chat, text }: { chat: KitJob["chat"]; text?: string }) {
  if (!chat?.link) return null;
  return (
    <Tooltip
      label={chat.nombre ? `Lo está haciendo el chat "${chat.nombre}"` : "Abrir el chat de Claude que lo está haciendo"}
    >
      <a
        className="flex-none text-xs font-semibold whitespace-nowrap text-[#321fad] hover:underline hover:underline-offset-3"
        href={chat.link}
      >
        {text ?? (chat.nombre ? `Ir al chat "${shortText(chat.nombre, 26)}"` : "Ir al chat")} →
      </a>
    </Tooltip>
  );
}

/** How each mark of a strip block looks (a winner to choose, a missing piece, a new scene, an imported one). */
const BLOCK_MARKS: Record<string, string> = {
  ganador:
    "border border-dashed border-[#d97706] bg-[repeating-linear-gradient(135deg,#fef3c7_0_6px,#fff_6px_12px)] text-[#92400e]",
  falta: "border border-dashed border-record bg-white text-status-rejected-foreground",
  nuevo: "border border-[#bfbecf] bg-white text-ink",
  importada: "bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.55)_0_5px,transparent_5px_10px)]",
};

/** A video's color strip: hooks, the body together, the closings. */
export function Strip({ pieces, draggable = false }: { pieces: readonly Piece[]; draggable?: boolean }) {
  const blocks = stripBlocks(pieces);
  return (
    <div
      className={cn("mt-2.5 flex h-[22px] gap-[3px]", draggable && "cursor-grab")}
      data-strip={draggable ? "" : undefined}
    >
      {blocks.map((block, index) => {
        const mark = block.mark ?? block.kind;
        const colored = !block.mark && block.kind !== "nuevo";
        return (
          <PieceTip key={`${block.label}-${index}`} pieces={block.pieces}>
            <i
              className={cn(
                "flex min-w-[26px] items-center justify-center overflow-hidden rounded-[4px] text-[10.5px] font-medium whitespace-nowrap not-italic",
                BLOCK_MARKS[mark],
              )}
              data-mark={mark}
              style={{
                flex: block.flex.toFixed(1),
                ...(colored
                  ? { background: PIECE_COLORS[block.type].background, color: PIECE_COLORS[block.type].text }
                  : {}),
              }}
            >
              {block.prefix}
              {block.mark === "ganador" ? "Hook ganador" : block.label}
            </i>
          </PieceTip>
        );
      })}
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

const LINE =
  "grid grid-cols-[86px_minmax(0,1fr)] gap-2.5 rounded-md px-2 py-1.5 text-sm leading-[1.45] [overflow-wrap:anywhere]";
const LINE_KEY = "pt-0.5 text-[11px] font-medium";
const LINE_WHEN = "mt-px block text-[10.5px] text-ink-mute not-italic";
const LINE_NOTE = "mt-0.5 block text-[12.5px] text-ink-soft";

/** «Tu nota: …» under a piece. */
function MyNote({ note }: { note: string | undefined }) {
  if (!note) return null;
  return (
    <span className="mt-[3px] flex items-start gap-[5px] text-[12.5px] text-[#92400e] [&_svg]:mt-0.5 [&_svg]:flex-none">
      <NoteIcon />
      <span>Tu nota: {note}</span>
    </span>
  );
}

/** What each piece of a video says, one under the other. */
export function PieceLines({ pieces }: { pieces: readonly Piece[] }) {
  return (
    <ol className="m-0 grid list-none gap-[3px] p-0">
      {pieces.map((piece, index) => {
        const key = `${piece.id}-${index}`;
        if (piece.isNew)
          return (
            <li key={key} className={cn(LINE, "border border-l-3 border-[#c6c4d6] border-l-ink bg-white")}>
              <span className={LINE_KEY}>
                Escena nueva<em className={LINE_WHEN}>{decimalComma(piece.d)} s</em>
              </span>
              <span>
                {piece.texto || "(sin pedido)"}
                <span className={LINE_NOTE}>
                  Música: {piece.musica ? "sí" : "no"} · Efectos de sonido: {piece.sfx ? "sí" : "no"}
                </span>
                <MyNote note={piece.myNote} />
              </span>
            </li>
          );
        const colors = PIECE_COLORS[piece.tipo];
        const missing = !!(piece.falta || piece.winner);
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
            key={key}
            className={cn(LINE, missing && "border border-dashed border-record bg-white")}
            style={missing ? undefined : { background: colors.background }}
          >
            <span className={LINE_KEY} style={{ color: colors.text }}>
              {piece.imported ? piece.id : lineName(piece)}
              <em className={LINE_WHEN}>{when}</em>
            </span>
            <span>
              {piece.texto}
              {piece.imported ? (
                <span className={cn(FROM_PILL, "ml-1.5 align-[1px]")} title="Viene de otro contenido">
                  ↗ {piece.imported.boardName}
                </span>
              ) : null}
              {piece.nota ? <span className={LINE_NOTE}>{piece.nota}</span> : null}
              <MyNote note={piece.myNote} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The kinds of state chip of a row. */
type TagKind = "state" | "render" | "claude" | "error";
const TAG =
  "relative inline-flex flex-none items-center gap-1.5 rounded-full px-[9px] py-[3px] text-xs font-medium whitespace-nowrap no-underline";
const TAG_BY_KIND: Record<TagKind, string> = {
  state: "",
  render: cn(GOLD_SOFT, "font-semibold animate-gold-glow motion-reduce:animate-none"),
  claude: cn(GOLD_SOFT, "font-semibold [&_svg]:text-gold-icon"),
  error: "bg-[#ffe4e6] text-[#9f1239]",
};

/** A state chip of the row, with its explanation on hover. */
function Tag({
  kind,
  title,
  style,
  children,
}: {
  kind: TagKind;
  title?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const tag = (
    <span className={cn(TAG, TAG_BY_KIND[kind])} data-kind={kind} style={style} tabIndex={title ? 0 : undefined}>
      {children}
    </span>
  );
  return title ? <Tooltip label={title}>{tag}</Tooltip> : tag;
}

/** A link chip to the video in Felia («Revisar →», «Aprobado»). */
function StateLink({
  vid,
  look,
  children,
}: {
  vid: string;
  look: (typeof REVIEW_STATES)[keyof typeof REVIEW_STATES];
  children: ReactNode;
}) {
  return (
    <Tooltip label="Abrir el video en la biblioteca de Felia">
      <a
        className={cn(TAG, "hover:underline")}
        data-kind="state"
        style={{ background: look.background, color: look.text }}
        href={`/v/${vid}`}
        target="_blank"
        rel="noreferrer"
      >
        {children}
      </a>
    </Tooltip>
  );
}

/** A small button of the detail («Reintentar», «Descartar», «Copiar para Claude»…). */
function DetailButton({ onClick, title, children }: { onClick: () => void; title?: string; children: ReactNode }) {
  const button = (
    <Button
      variant="outline"
      size="sm"
      className={SMALL_ACTION}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {children}
    </Button>
  );
  return title ? <Tooltip label={title}>{button}</Tooltip> : button;
}

/** «Copiar para Claude» of a queued request, that says «¡Copiado!» for a moment. */
export function CopyJobButton({ job }: { job: KitJob }) {
  const scale = useScale();
  const [copied, setCopied] = useState(false);
  return (
    <DetailButton
      onClick={() => {
        void copyToClipboard(copyTextForJob(scale.projectId ?? "", job)).then((ok) => {
          if (!ok) return notify.error(COPY_REFUSED);
          setCopied(true);
          setTimeout(() => setCopied(false), COPIED_MS);
        });
      }}
    >
      {copied ? "¡Copiado!" : "Copiar para Claude"}
    </DetailButton>
  );
}

/** The actions of a request: copy it for Claude, retry it, discard it. */
function JobActions({ job }: { job: KitJob }) {
  const scale = useScale();
  return (
    <>
      {job.estado === "aclaude" ? <CopyJobButton job={job} /> : null}
      {job.estado === "error" ? (
        <DetailButton onClick={() => void scale.jobAction(job.id, "retry")}>Reintentar</DetailButton>
      ) : null}
      {job.vid ? (
        <DetailButton
          title="Saca la tarjeta de acá; el video sigue en Felia"
          onClick={() => void scale.jobAction(job.id, "delete")}
        >
          Sacar de acá
        </DetailButton>
      ) : (
        <DetailButton onClick={() => void scale.jobAction(job.id, "delete")}>Descartar</DetailButton>
      )}
    </>
  );
}

/** The dot's color for what is waiting or on its way. */
const DOT_BY_KIND: Record<string, string> = {
  claude: "bg-gold-strong",
  rendering: "bg-[#d97706] animate-beat motion-reduce:animate-none",
};

/**
 * A row of the list.
 *
 * @param props the video (a board video or a variant sent).
 * @returns the row.
 */
export function VideoRow({ video }: { video: ListedVideo }) {
  const scale = useScale();
  const data = scale.data;
  const code = video.code;
  const pieces = data ? piecesOf(data.board, video) : [];
  const felia = data?.felia[code];
  const job: KitJob | null = !data
    ? null
    : video.job
      ? (data.jobs.find((candidate) => candidate.id === video.job?.id) ?? null)
      : video.vid
        ? null
        : jobOfVideo(data.jobs, code);
  const isJobRow = !!video.job;
  const state = reviewStateOf(felia);
  const open = scale.expanded === code;
  const source = data ? sourceById(data.board, video.fuente) : undefined;
  const name = isJobRow ? video.nombre || code : video.nombre || felia?.title || code;
  const editing = data ? editingOf(data, video, scale.styleList) : null;
  const badge = isJobRow ? { label: closeLabelOf(pieces) } : videoBadge(video as BoardVideo, pieces);
  const colors = REVIEW_STATES[state];

  /** The dot and the state on the right. */
  let dot = colors.color;
  let dotKind: string | undefined;
  let tag: ReactNode;
  if (job && job.estado === "aclaude") {
    dot = "";
    dotKind = "claude";
    tag = (
      <Tag kind="claude" title={textForClaude(job, scale.attentive)}>
        <SparkIcon size={12} />
        Espera a Claude
      </Tag>
    );
  } else if (job && jobActive(job)) {
    dot = "";
    dotKind = "rendering";
    tag = (
      <Tag
        kind="render"
        title={job.estado === "pendiente" ? "En cola: Claude lo arma en cuanto pueda" : "Claude lo está renderizando"}
      >
        Renderizando
      </Tag>
    );
  } else if (job && job.estado === "error" && (isJobRow || !felia)) {
    dot = "#E11D48";
    tag = (
      <Tag kind="error" title={job.error || "No se pudo renderizar"}>
        No salió
      </Tag>
    );
  } else if (isJobRow && job?.vid) {
    tag = (
      <StateLink vid={job.vid} look={colors}>
        {state === "ok" ? "Aprobado" : state === "redo" ? "Para rehacer" : "Revisar →"}
      </StateLink>
    );
  } else if (job?.vid && felia && state === "rev") {
    tag = (
      <StateLink vid={felia.vid} look={colors}>
        Revisar →
      </StateLink>
    );
  } else {
    const versions =
      felia?.iter && !video.vid
        ? ` · ${code.split("_").pop()}.${felia.iter}`
        : felia && felia.versiones > 1
          ? ` · ${felia.versiones} versiones`
          : "";
    tag = (
      <Tag kind="state" style={{ background: colors.background, color: colors.text }}>
        {colors.label}
        {versions}
      </Tag>
    );
  }

  const toggle = () => scale.setExpanded(open ? null : code);
  const groupDot = groupColor(data?.board.grupos ?? [], video.grupo);
  const jobLike = isJobRow || !!job;
  const message = job ? jobMessage(job, scale.attentive) : "";
  const shownVid = isJobRow ? job?.vid : felia?.vid;
  const campaign = "campaign" in badge ? badge.campaign : null;
  const campaignColors = campaign ? (CAMPAIGN_COLORS[campaign] ?? CAMPAIGN_FALLBACK) : CAMPAIGN_FALLBACK;

  return (
    <li
      className={cn(
        "relative cursor-pointer border-b border-line-soft py-3 pr-1 pl-2.5 transition-colors hover:bg-white/60",
        "before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-0.5 before:rounded-[2px] before:content-['']",
        jobLike && "before:bg-gold-line-soft",
        open && "bg-white before:bg-ink hover:bg-white",
        "data-arrived:animate-arrived motion-reduce:data-arrived:animate-none",
      )}
      aria-label={name}
      data-code={code}
      data-group-color={groupDot}
      style={{ visibility: video.job && scale.hiddenJob === video.job.id ? "hidden" : undefined }}
      onMouseEnter={() => scale.setHighlighted(code)}
      onMouseLeave={() => scale.setHighlighted(null)}
      onClick={(event) => {
        // the row opens from anywhere but its links and buttons (and not right after dragging its strip)
        if ((event.target as Element).closest("a,button,select") || document.body.dataset["justDragged"] !== undefined)
          return;
        toggle();
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <i
          className={cn("size-[9px] flex-none rounded-full bg-[#9795aa]", dotKind && DOT_BY_KIND[dotKind])}
          data-kind={dotKind}
          style={dot ? { background: dot } : undefined}
          aria-hidden="true"
        />
        <button
          type="button"
          className="min-w-0 flex-[1_1_160px] cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-medium text-ink"
          aria-expanded={open}
          title={felia?.title ?? name}
          onClick={toggle}
        >
          {name}
        </button>
        {"label" in badge && badge.label ? <CloseBadge label={badge.label} /> : null}
        {campaign ? (
          <span className={BADGE} style={{ background: campaignColors[0], color: campaignColors[1] }}>
            {campaign}
          </span>
        ) : null}
        {editing ? <EditingLabel editing={editing} /> : null}
        {video.combo ? (
          <span className={BADGE} style={{ background: PIECE_COLORS.hook.background, color: PIECE_COLORS.hook.text }}>
            2 hooks
          </span>
        ) : null}
        <span className="flex-none text-[11.5px] font-medium text-ink-mute">~{videoDuration(video, pieces)} s</span>
        {job && jobActive(job) ? <ChatLink chat={job.chat} text="Ir al chat" /> : null}
        <span className="ml-auto flex">{tag}</span>
      </div>
      <Strip pieces={pieces} draggable={!!source?.versiones} />
      {open ? (
        <div className="mt-3 cursor-default border-t border-[#e5e4ef] pt-2.5">
          <PieceLines pieces={pieces} />
          {!isJobRow && video.nota ? <p className={NOTE}>{video.nota}</p> : null}
          {message ? <p className={NOTE}>{message}</p> : null}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {shownVid ? (
              <Button variant="outline" asChild size="sm" className={SMALL_ACTION}>
                <a href={`/v/${shownVid}`} target="_blank" rel="noreferrer">
                  Abrir en Felia
                </a>
              </Button>
            ) : null}
            {source?.versiones ? (
              <>
                <DetailButton onClick={() => scale.openInBuilder(code)}>Abrir en el armador</DetailButton>
                <DetailButton
                  title="Claude lo hace con otro estilo, con el mismo crudo: sale como un video nuevo"
                  onClick={() => void scale.otherStyleForVideo(code)}
                >
                  Otro estilo
                </DetailButton>
              </>
            ) : null}
            {job ? <JobActions job={job} /> : null}
            <span className="text-[12.5px] [overflow-wrap:anywhere] text-ink-mute">
              {felia
                ? `${felia.title ?? ""} · ${felia.comments ?? 0} comentario${felia.comments === 1 ? "" : "s"}` +
                  (felia.versiones > 1 ? ` · ${felia.versiones} versiones` : "")
                : isJobRow
                  ? `Pedido ${shortWhen(job?.creado)}`
                  : source?.versiones
                    ? "Todavía no está hecha: abrila en el armador para verla al instante."
                    : `Todavía no está en Felia. Los tiempos son del crudo ${source?.archivo ?? ""}.`}
            </span>
          </div>
        </div>
      ) : null}
    </li>
  );
}

const NOTE = "m-0 mt-2.5 border-l-2 border-line pl-2.5 text-[13px] leading-[1.45] text-ink-soft";
