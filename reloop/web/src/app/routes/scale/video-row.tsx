/**
 * One video of a sheet's list, as a row: its state dot, name, labels (Anuncio / Reel, Solo cortes / Editado · …),
 * duration and state («Para revisar», «En proceso», «Espera a Claude», «No salió», «Revisar →»), its color strip
 * and, when opened, what each piece says and its actions. The same row is a board video or a variant sent to
 * render.
 */
import { GENERATE_VIDEO, pieceLabel } from "../../../comun/scale-labels.ts";
import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { Badge, type BadgeProps } from "../../../ui/badge.tsx";
import { Button } from "../../../ui/button.tsx";
import { StatusBadge, StatusDot, type StatusTone } from "../../../ui/status.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { BoardVideo } from "../../api/queries/scale.ts";
import { TurnOnAttentiveButton } from "../../components/turn-on-attentive.tsx";
import { copyToClipboard } from "./clipboard.ts";
import { PIECE_COLORS, groupColor } from "./piece-colors.ts";
import { PieceTip } from "./piece-tooltip.tsx";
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
  renderAllPlan,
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

/** The badge of each closing that has a name of its own («Anuncio», «Reel»); «Sin cierre» is a plain one. */
const CLOSE_VARIANTS: Partial<Record<CloseLabel, BadgeProps["variant"]>> = {
  anuncio: "success-light",
  reel: "primary-light",
};

/** «↗ Otro contenido»: where an imported piece comes from. */
export function FromBadge({ boardName, className }: { boardName: string | undefined; className?: string }) {
  return (
    <Badge variant="outline" className={className} title="Viene de otro contenido">
      ↗ {boardName}
    </Badge>
  );
}

/** «Solo cortes» / «Editado · Reel» (with how many, under the sheet). */
export function EditingLabel({ editing, count = 0 }: { editing: Editing; count?: number }) {
  const scale = useScale();
  const label = editingLabel(editing, scale.styleList);
  return (
    <Badge title={label.title} variant={editing.modo === "cortes" ? "outline" : "warning-light"}>
      {label.text}
      {count ? ` · ${count}` : ""}
    </Badge>
  );
}

/** «Anuncio» / «Reel» / «Sin cierre», from what the closing says. */
export function CloseBadge({ label }: { label: CloseLabel }) {
  return (
    <Badge variant={CLOSE_VARIANTS[label] ?? "secondary"} data-label={label} title={CLOSE_LABELS[label].title}>
      {CLOSE_LABELS[label].name}
    </Badge>
  );
}

/** The campaigns' badges (the stores' boards); any other campaign is a plain one. */
const CAMPAIGN_VARIANTS: Record<string, BadgeProps["variant"]> = {
  ABO: "primary-light",
  CBO: "info-light",
  Tibio: "secondary",
  Caliente: "destructive-light",
};

/** A link to the Claude chat doing a request. */
export function ChatLink({ chat, text }: { chat: KitJob["chat"]; text?: string }) {
  if (!chat?.link) return null;
  return (
    <Tooltip
      label={chat.nombre ? `Lo está haciendo el chat "${chat.nombre}"` : "Abrir el chat de Claude que lo está haciendo"}
    >
      <Button variant="link" size="xs" asChild className="flex-none">
        <a href={chat.link}>{text ?? (chat.nombre ? `Ir al chat "${shortText(chat.nombre, 26)}"` : "Ir al chat")} →</a>
      </Button>
    </Tooltip>
  );
}

/** How each mark of a strip block looks (a winner to choose, a missing piece, a new scene, an imported one). */
const BLOCK_MARKS: Record<string, string> = {
  ganador: "border border-dashed border-warning bg-warning/10 text-warning-foreground",
  falta: "border border-dashed border-destructive bg-background text-destructive-foreground",
  nuevo: "border border-input bg-background text-foreground",
  importada:
    "bg-[repeating-linear-gradient(135deg,color-mix(in_oklch,var(--background)_55%,transparent)_0_5px,transparent_5px_10px)]",
};

/** A video's color strip: hooks, the body together, the closings. */
export function Strip({ pieces, draggable = false }: { pieces: readonly Piece[]; draggable?: boolean }) {
  const blocks = stripBlocks(pieces);
  return (
    <div
      className={cn("mt-2.5 flex min-h-[22px] flex-wrap gap-[3px]", draggable && "cursor-grab")}
      data-strip={draggable ? "" : undefined}
    >
      {blocks.map((block, index) => {
        const mark = block.mark ?? block.kind;
        const colored = !block.mark && block.kind !== "nuevo";
        return (
          <PieceTip key={`${block.label}-${index}`} pieces={block.pieces}>
            <i
              className={cn(
                "flex min-h-[22px] min-w-max items-center justify-center rounded-sm px-1 text-[10.5px] font-medium whitespace-nowrap not-italic",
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
              {block.label}
            </i>
          </PieceTip>
        );
      })}
    </div>
  );
}

/** The name of a piece's line in a video's detail. */
function lineName(piece: Piece): string {
  const label = pieceLabel(piece.id);
  if (label !== piece.id) return label;
  const names: Partial<Record<Piece["tipo"], string>> = {
    cuerpo: "Cuerpo",
    oferta: "Oferta",
    ext: "Cierre ext.",
    rmk: "Ya lo vio",
    pausa: "Acción",
  };
  if (piece.tipo === "cta") return piece.id === "WEB" ? "Web" : "Cierre";
  return names[piece.tipo] ?? piece.id;
}

const LINE =
  "grid grid-cols-[86px_minmax(0,1fr)] gap-2.5 rounded-md px-2 py-1.5 text-sm leading-[1.45] [overflow-wrap:anywhere]";
const LINE_KEY = "pt-0.5 text-[11px] font-medium";
const LINE_WHEN = "mt-px block text-[10.5px] text-muted-foreground not-italic";
const LINE_NOTE = "mt-0.5 block text-[12.5px] text-muted-foreground";

/** «Tu nota: …» under a piece. */
function MyNote({ note }: { note: string | undefined }) {
  if (!note) return null;
  return (
    <span className="mt-[3px] flex items-start gap-[5px] text-[12.5px] text-warning-foreground [&_svg]:mt-0.5 [&_svg]:flex-none">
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
            <li key={key} className={cn(LINE, "border border-l-3 border-input border-l-foreground bg-background")}>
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
            className={cn(LINE, missing && "border border-dashed border-destructive bg-background")}
            style={missing ? undefined : { background: colors.background }}
          >
            <span className={LINE_KEY} style={{ color: colors.text }}>
              {piece.imported ? piece.id : lineName(piece)}
              <em className={LINE_WHEN}>{when}</em>
            </span>
            <span>
              {piece.texto}
              {piece.imported ? <FromBadge boardName={piece.imported.boardName} className="ml-1.5" /> : null}
              {piece.nota ? <span className={LINE_NOTE}>{piece.nota}</span> : null}
              <MyNote note={piece.myNote} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The kinds of chip a request has on its row: rendering, waiting for Claude, failed. */
type TagKind = "render" | "claude" | "error";
const TAG_VARIANTS: Record<TagKind, BadgeProps["variant"]> = {
  render: "warning-light",
  claude: "warning-light",
  error: "destructive-light",
};

/** A request's chip on the row, with its explanation on hover and on keyboard focus. */
function Tag({ kind, title, children }: { kind: TagKind; title: string; children: ReactNode }) {
  return (
    <Tooltip label={title}>
      <Badge
        variant={TAG_VARIANTS[kind]}
        data-kind={kind}
        tabIndex={0}
        className={cn(kind === "render" && "animate-gold-glow motion-reduce:animate-none")}
      >
        {children}
      </Badge>
    </Tooltip>
  );
}

/** A link to the video in Reloop with its state («Revisar →», «Aprobado»). */
function StateLink({ vid, tone, children }: { vid: string; tone: StatusTone; children: ReactNode }) {
  return (
    <Tooltip label="Abrir el video en la biblioteca de Reloop">
      <a className="inline-flex hover:underline" data-kind="state" href={`/v/${vid}`} target="_blank" rel="noreferrer">
        <StatusBadge tone={tone}>{children}</StatusBadge>
      </a>
    </Tooltip>
  );
}

/** A small button of the detail («Reintentar», «Descartar», «Copiar para Claude»…). */
function DetailButton({
  onClick,
  title,
  children,
  disabled,
}: {
  onClick: () => void;
  title?: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  const button = (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled}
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
function JobActions({ job, regenerate }: { job: KitJob; regenerate: boolean }) {
  const scale = useScale();
  const [pending, setPending] = useState(false);
  async function change(operation: "retry" | "delete") {
    if (pending) return;
    setPending(true);
    await scale.jobAction(job.id, operation);
    setPending(false);
  }
  return (
    <>
      {regenerate ? (
        <Button size="sm" disabled={pending || !!scale.sending} onClick={() => void change("retry")}>
          <SparkIcon />
          {pending ? "Enviando…" : "Volver a generar"}
        </Button>
      ) : null}
      {job.estado === "aclaude" ? (
        <>
          <TurnOnAttentiveButton size="sm" />
          <CopyJobButton job={job} />
        </>
      ) : null}
      {job.estado === "error" ? (
        <DetailButton disabled={pending} onClick={() => void change("retry")}>
          Reintentar
        </DetailButton>
      ) : null}
      {job.vid ? (
        <DetailButton title="Quita el pedido de la lista" disabled={pending} onClick={() => void change("delete")}>
          Sacar de acá
        </DetailButton>
      ) : (
        <DetailButton disabled={pending} onClick={() => void change("delete")}>
          Descartar
        </DetailButton>
      )}
    </>
  );
}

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
  const reloop = data?.reloop[code];
  const job: KitJob | null = !data
    ? null
    : video.job
      ? (data.jobs.find((candidate) => candidate.id === video.job?.id) ?? null)
      : video.vid && reloop
        ? null
        : jobOfVideo(data.jobs, code);
  const isJobRow = !!video.job;
  const state = reviewStateOf(reloop);
  const open = scale.expanded === code;
  const source = data ? sourceById(data.board, video.fuente) : undefined;
  const name = isJobRow ? video.nombre || code : video.nombre || reloop?.title || code;
  const editing = data ? editingOf(data, video, scale.styleList) : null;
  const badge = isJobRow ? { label: closeLabelOf(pieces) } : videoBadge(video as BoardVideo, pieces);
  const look = REVIEW_STATES[state];

  /** The dot (its tone, and whether it beats: on its way) and the state on the right. */
  let dotTone: StatusTone = look.tone;
  let dotBeats = false;
  let tag: ReactNode;
  if (job && job.estado === "aclaude") {
    dotTone = "working";
    tag = (
      <Tag kind="claude" title={textForClaude(job, scale.attentive)}>
        <SparkIcon size={12} />
        Espera a Claude
      </Tag>
    );
  } else if (job && jobActive(job)) {
    dotTone = "working";
    dotBeats = true;
    tag = (
      <Tag
        kind="render"
        title={job.estado === "pendiente" ? "En cola: Claude lo arma en cuanto pueda" : "Claude lo está armando"}
      >
        En proceso
      </Tag>
    );
  } else if (job && job.estado === "error" && (isJobRow || !reloop)) {
    dotTone = "rejected";
    tag = (
      <Tag kind="error" title={job.error || "No se pudo generar el video"}>
        No salió
      </Tag>
    );
  } else if (isJobRow && job?.vid && reloop) {
    tag = (
      <StateLink vid={job.vid} tone={look.tone}>
        {state === "ok" ? "Aprobado" : state === "redo" ? "Para rehacer" : "Revisar →"}
      </StateLink>
    );
  } else if (job?.vid && reloop && state === "rev") {
    tag = (
      <StateLink vid={reloop.vid} tone={look.tone}>
        Revisar →
      </StateLink>
    );
  } else {
    const versions =
      reloop?.iter && !video.vid
        ? ` · ${code.split("_").pop()}.${reloop.iter}`
        : reloop && reloop.versiones > 1
          ? ` · ${reloop.versiones} versiones`
          : "";
    tag = (
      <StatusBadge tone={look.tone}>
        {look.label}
        {versions}
      </StatusBadge>
    );
  }

  const toggle = () => scale.setExpanded(open ? null : code);
  const groupDot = groupColor(data?.board.grupos ?? [], video.grupo);
  const jobLike = isJobRow || !!job;
  const message = job ? jobMessage(job, scale.attentive) : "";
  const shownVid = reloop?.vid;
  const canRender =
    open &&
    !isJobRow &&
    !!data?.board.armador &&
    !!source &&
    renderAllPlan(data, source, scale.activeFilter).ready.some((ready) => ready.code === code);
  const campaign = "campaign" in badge ? badge.campaign : null;

  return (
    <li
      className={cn(
        "relative cursor-pointer border-b border-border py-3 pr-1 pl-2.5 transition-colors hover:bg-muted/50",
        "before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-0.5 before:rounded-[2px] before:content-['']",
        jobLike && "before:bg-warning/40",
        open && "bg-muted/50 before:bg-foreground",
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
        <StatusDot tone={dotTone} className={cn(dotBeats && "animate-beat motion-reduce:animate-none")} />
        <button
          type="button"
          className={cn(
            "min-w-0 flex-[1_1_160px] cursor-pointer border-0 bg-transparent p-0 text-left text-sm font-medium text-foreground",
            open ? "[overflow-wrap:anywhere]" : "truncate",
          )}
          aria-expanded={open}
          title={reloop?.title ?? name}
          onClick={toggle}
        >
          {name}
        </button>
        {"label" in badge && badge.label ? <CloseBadge label={badge.label} /> : null}
        {campaign ? <Badge variant={CAMPAIGN_VARIANTS[campaign] ?? "secondary"}>{campaign}</Badge> : null}
        {editing ? <EditingLabel editing={editing} /> : null}
        {video.combo ? <Badge variant="warning-light">2 ganchos</Badge> : null}
        <span className="flex-none text-[11.5px] font-medium text-muted-foreground">
          ~{videoDuration(video, pieces)} s
        </span>
        {job && jobActive(job) ? <ChatLink chat={job.chat} text="Ir al chat" /> : null}
        <span className="ml-auto flex">{tag}</span>
      </div>
      <Strip pieces={pieces} draggable={!!source?.versiones} />
      {open ? (
        <div className="mt-3 cursor-default border-t border-border pt-2.5">
          <div
            ref={revealActions}
            className="mb-2.5 flex scroll-mt-[var(--scale-stuck,112px)] scroll-mb-20 flex-wrap items-center gap-2"
          >
            {shownVid ? (
              <Button variant="outline" asChild size="sm">
                <a href={`/v/${shownVid}`} target="_blank" rel="noreferrer">
                  Abrir en Reloop
                </a>
              </Button>
            ) : null}
            {canRender && source ? (
              <Button size="sm" disabled={!!scale.sending} onClick={() => void scale.renderVideos(source.id, code)}>
                <SparkIcon />
                {GENERATE_VIDEO}
              </Button>
            ) : null}
            {job ? <JobActions job={job} regenerate={isJobRow && !!job.vid && !reloop} /> : null}
            {source?.versiones ? (
              <>
                <DetailButton onClick={() => scale.openInBuilder(code)}>Abrir en el armador</DetailButton>
                <DetailButton
                  title="Claude lo hace con otro estilo, con la misma grabación: sale como un video nuevo"
                  onClick={() => void scale.otherStyleForVideo(code)}
                >
                  Otro estilo
                </DetailButton>
              </>
            ) : null}
            <span className="text-[12.5px] [overflow-wrap:anywhere] text-muted-foreground">
              {reloop
                ? `${reloop.title ?? ""} · ${reloop.comments ?? 0} comentario${reloop.comments === 1 ? "" : "s"}` +
                  (reloop.versiones > 1 ? ` · ${reloop.versiones} versiones` : "")
                : isJobRow
                  ? `Pedido ${shortWhen(job?.creado)}`
                  : source?.versiones
                    ? "Todavía no está hecha."
                    : `Todavía no está en Reloop. Los tiempos son de la grabación ${source?.archivo ?? ""}.`}
            </span>
          </div>
          <PieceLines pieces={pieces} />
          {!isJobRow && video.nota ? <p className={NOTE}>{video.nota}</p> : null}
          {message ? <p className={NOTE}>{message}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

/** Only on opening the row: leave its actions clear of the fixed header and the batch button. */
const revealActions = (element: HTMLDivElement | null) => element?.scrollIntoView?.({ block: "nearest" });

const NOTE = "m-0 mt-2.5 border-l-2 border-border pl-2.5 text-[13px] leading-[1.45] text-muted-foreground";
