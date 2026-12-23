/**
 * One piece, slide by slide (`/studio#/pieza/<id>`): the strip of slides, the slide with the marks over it, its
 * comments and the box to write one (or dictate it), the post's text, the older versions (and going back to one), and
 * the bar at the bottom with what the status allows: «Hacer de nuevo» (Claude redoes it with the comments),
 * «Aprobar», «Volver a Revisar» and «Descargar todo». A new version from Claude shows by itself.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Mic } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "cn";
import { Badge } from "../../../ui/badge.tsx";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea, SelectField } from "../../../ui/fields.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { Tabs, TabsList, TabsTrigger } from "../../../ui/tabs.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { STUDIO_KEYS, studioChanges, studioPieceQuery, type StudioCommentDraft } from "../../api/queries/studio.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { copyText } from "../../lib/share.ts";
import { useClaudeRequest } from "../production/use-claude-request.tsx";
import { useDictation } from "../../lib/use-dictation.ts";
import { MarksLayer, MarksToolbar, useSlideMarks } from "./slide-marks.tsx";
import {
  HOME_HASH,
  PIECE_RESOURCE,
  STUDIO_JOB,
  aspectRatioOf,
  commentsOfSlide,
  downloadBaseName,
  pendingCommentCount,
  redoRequest,
  slidesOf,
  versionNumbers,
  type PieceStatus,
  type StudioComment,
  type StudioMode,
  type StudioPiece,
  type StudioSlide,
} from "./studio-model.ts";
import { readOwnerName } from "./studio-storage.ts";
import { KindPill, StatusChip } from "./studio-ui.tsx";

const NOTICE_MS = 5000;
const LONG_NOTICE_MS = 7000;
const UNSAVED_NOTICE_MS = 4000;
/** The downloads go one by one, with this pause, so the browser takes them all. */
const DOWNLOAD_GAP_MS = 450;
const DOWNLOAD_URL_LIFETIME_MS = 4000;
/**
 * The color of a comment that comes without one. A content color, not the page's: it is the mark's color as Reloop
 * saves it with the comment (`MARK_COLORS` in slide-marks.tsx), the same one drawn on the slide.
 */
const DEFAULT_COMMENT_COLOR = "#22C55E";

const rawUrl = (id: string): string => `/raw/${encodeURIComponent(id)}`;
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The footer's buttons: ReUI's big size (`lg`), side by side across the width on the phone. */
const FOOTER_BUTTON = "max-sm:flex-1";
/** A block's title in the side column. */
const BLOCK_TITLE = "mb-1 text-sm font-semibold";

/**
 * Copies a text and says so (or that the browser did not let it).
 *
 * @param text what to copy.
 * @param said what to tell the person once copied.
 * @param durationMs how long that notice stays.
 */
async function copyAndSay(text: string, said: string, durationMs?: number): Promise<void> {
  if (await copyText(text)) notify.info(said, durationMs);
  else notify.error("El navegador no dejó copiar. Probá de nuevo.");
}

/**
 * Downloads the slides one by one into the browser's downloads (`<base>-01.jpg`, `<base>-02.mp4`…), with a pause between
 * them so the browser takes them all.
 *
 * @param slides the piece's slides (one without a file is skipped).
 * @param base the files' name.
 * @throws Error when Reloop does not hand over a slide (which one, the request and its status).
 */
async function downloadSlides(slides: readonly StudioSlide[], base: string): Promise<void> {
  for (const [index, each] of slides.entries()) {
    if (!each.archivo) continue;
    const response = await fetch(rawUrl(each.archivo));
    if (!response.ok)
      throw new Error(`No pude bajar la placa ${index + 1} (GET ${rawUrl(each.archivo)} → ${response.status})`);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `${base}-${String(index + 1).padStart(2, "0")}.${each.mime === "video/mp4" ? "mp4" : "jpg"}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
    await sleep(DOWNLOAD_GAP_MS);
  }
}

/**
 * A slide's image or video. Without a file, an empty box with the slide's shape.
 *
 * @param props the slide, whether it is the big one (a video gets its controls), its shape and its classes.
 * @returns the media.
 */
function SlideMedia({
  slide,
  big = false,
  aspectRatio,
  className,
}: {
  slide: StudioSlide | null;
  big?: boolean;
  aspectRatio: string;
  className?: string;
}) {
  const file = slide?.archivo;
  if (file && slide.mime === "video/mp4")
    return (
      <video
        src={rawUrl(file)}
        muted
        playsInline
        preload="metadata"
        loop
        controls={big}
        className={cn("block w-full", className)}
      />
    );
  if (file)
    return (
      <img src={rawUrl(file)} alt="" loading={big ? undefined : "lazy"} className={cn("block w-full", className)} />
    );
  return <div style={{ aspectRatio }} className={className} />;
}

/**
 * The piece's view. The page mounts one per piece (`key`), so `id` does not change while it lives.
 *
 * @param props the piece and how to say which tab the piece is.
 * @returns the view.
 */
export function PieceView({ id, onPieceMode }: { id: string; onPieceMode: (mode: StudioMode) => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  // A failed refetch keeps the last piece on screen (TanStack keeps `data`; the next one, 5 s later, tries again).
  const query = useQuery(studioPieceQuery(api, id));
  const piece = query.data;

  const [selectedSlide, setSelectedSlide] = useState(1);
  const [viewedVersion, setViewedVersion] = useState<number | null>(null);
  const [commentText, setCommentText] = useState("");
  const commentBoxRef = useRef<HTMLTextAreaElement | null>(null);
  const marks = useSlideMarks((text) => notify.info(text));

  const versions = piece ? versionNumbers(piece) : [];
  /** The older version being viewed, while the piece still keeps it. */
  const olderVersion =
    piece && viewedVersion !== null && viewedVersion !== piece.version && versions.includes(viewedVersion)
      ? viewedVersion
      : null;
  const slides = piece ? slidesOf(piece, olderVersion) : [];
  const slideNumber = selectedSlide > slides.length ? 1 : selectedSlide;
  const slide = slides[slideNumber - 1] ?? null;
  const aspectRatio = aspectRatioOf(piece?.tipo ?? null);
  const slideComments = piece ? commentsOfSlide(piece, slideNumber) : [];
  const pendingCount = piece ? pendingCommentCount(piece) : 0;
  const slideHasPending = (number: number): boolean =>
    olderVersion === null && !!piece && commentsOfSlide(piece, number).some((comment) => !comment.resuelto);

  const dictation = useDictation({
    target: () => ({
      read: () => commentText,
      write: setCommentText,
      focus: () => commentBoxRef.current?.focus(),
    }),
    onStart: () => undefined,
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (text) => notify.info(text, NOTICE_MS),
  });

  /** Whether there is a comment not saved yet: its text, its marks or what is being dictated. */
  const hasDraft =
    marks.shapes.length > 0 ||
    !!marks.textField ||
    !!commentText.trim() ||
    dictation.recording ||
    dictation.hint === "transcribing";
  const resetDraft = (): void => {
    setCommentText("");
    marks.clear();
    marks.setTool(null);
  };

  // The piece's tab is marked in the header.
  const kind = piece?.tipo;
  useEffect(() => {
    if (kind) onPieceMode(kind);
  }, [kind, onPieceMode]);

  // A new version from Claude: back to the first slide of the new one, unless a comment is being written. That one is
  // only here: it stays, on its slide, until the person saves it.
  const shownVersionRef = useRef<number | undefined>(undefined);
  /** A version this page made (going back to an older one) is not news. */
  const ownVersionRef = useRef<number | null>(null);
  const version = piece?.version;
  const onNewVersion = useEffectEvent((newVersion: number) => {
    const slideIsGone = selectedSlide > slides.length;
    setViewedVersion(null);
    if (!hasDraft || slideIsGone) setSelectedSlide(1);
    if (!hasDraft) resetDraft();
    if (newVersion === ownVersionRef.current) ownVersionRef.current = null;
    else if (!hasDraft) notify.info(`Llegó la versión ${newVersion}: revisala.`, NOTICE_MS);
    else if (slideIsGone)
      notify.info(
        `Llegó la versión ${newVersion} y ya no tiene la placa ${selectedSlide}. Tu comentario quedó en la placa 1 sin guardar: fijate si todavía va.`,
        LONG_NOTICE_MS,
      );
    else
      notify.info(
        `Llegó la versión ${newVersion}. Tu comentario sigue acá sin guardar: fijate si todavía va y guardalo.`,
        LONG_NOTICE_MS,
      );
  });
  useEffect(() => {
    const previous = shownVersionRef.current;
    shownVersionRef.current = version;
    if (version !== undefined && previous !== undefined && version !== previous) onNewVersion(version);
  }, [version]);

  // ---- changes: each answers the whole piece, which goes into the query
  const keep = (saved: StudioPiece): void => {
    queryClient.setQueryData(STUDIO_KEYS.piece(id), saved);
    void queryClient.invalidateQueries({ queryKey: STUDIO_KEYS.pieces });
  };
  const fail = (what: string, error: unknown): void => {
    console.error(`PieceView:${what} failed (pieza ${id})`, error);
    notify.error(messageForPerson(error));
  };
  const statusChange = useMutation({
    mutationKey: ["studio", "status", id],
    mutationFn: (status: PieceStatus) => studioChanges.setStatus(api, id, status),
  });
  const redoStop = useMutation({
    mutationKey: ["studio", "stopRedo", id],
    mutationFn: () => studioChanges.stopRedo(api, id),
  });
  const commentChange = useMutation({
    mutationKey: ["studio", "comment", id],
    mutationFn: (draft: StudioCommentDraft) => studioChanges.comment(api, id, draft),
  });
  const commentDeletion = useMutation({
    mutationKey: ["studio", "deleteComment", id],
    mutationFn: (commentId: string) => studioChanges.deleteComment(api, id, commentId),
  });
  const versionReturn = useMutation({
    mutationKey: ["studio", "goBack", id],
    mutationFn: (versionNumber: number) => studioChanges.goBackTo(api, id, versionNumber),
  });

  const claude = useClaudeRequest({
    kind: STUDIO_JOB[piece?.tipo ?? "carrusel"],
    resource: PIECE_RESOURCE + id,
    onSaved: () => {
      void queryClient.invalidateQueries({ queryKey: STUDIO_KEYS.piece(id) });
      void queryClient.invalidateQueries({ queryKey: STUDIO_KEYS.pieces });
    },
    // nobody is redoing it any more
    onCancelled: () => {
      if (piece?.estado === "hacer_de_nuevo") void stopRedo();
    },
  });

  async function setStatus(status: PieceStatus): Promise<boolean> {
    try {
      keep((await statusChange.mutateAsync(status)).pieza);
      return true;
    } catch (statusError) {
      fail(`setStatus(${status})`, statusError);
      return false;
    }
  }

  async function stopRedo(): Promise<void> {
    try {
      keep((await redoStop.mutateAsync()).pieza);
    } catch (stopError) {
      fail("stopRedo", stopError);
    }
  }

  /** Whether there is a comment or a mark not saved yet; if so, says so. */
  function hasUnsavedComment(): boolean {
    if (!hasDraft) return false;
    notify.info("Guardá el comentario de esta placa antes de pasar a otra (o borralo).", UNSAVED_NOTICE_MS);
    return true;
  }
  const chooseSlide = (number: number): void => {
    if (number === slideNumber || hasUnsavedComment()) return;
    setSelectedSlide(number);
  };

  async function saveComment(): Promise<void> {
    const text = commentText.trim();
    const draw = marks.shapes;
    if (marks.textField) {
      // a text over its limit is still in its field: the comment would go without it
      notify.info("Terminá el texto que estás escribiendo sobre la placa: Enter lo deja y Escape lo borra.");
      return;
    }
    if (!text && !draw.length) {
      commentBoxRef.current?.focus();
      notify.info("Escribí qué cambiarías o marcá la placa.");
      return;
    }
    if (dictation.recording) dictation.stop();
    try {
      keep((await commentChange.mutateAsync({ placa: slideNumber, text, draw, name: readOwnerName() })).pieza);
      resetDraft();
      notify.info("Comentario guardado.");
    } catch (commentError) {
      fail("saveComment", commentError);
    }
  }
  async function deleteComment(comment: StudioComment): Promise<void> {
    try {
      keep((await commentDeletion.mutateAsync(comment.id)).pieza);
    } catch (deleteError) {
      fail(`deleteComment(${comment.id})`, deleteError);
    }
  }
  async function goBackToViewed(): Promise<void> {
    if (olderVersion === null) return;
    try {
      const saved = (await versionReturn.mutateAsync(olderVersion)).pieza;
      ownVersionRef.current = saved.version;
      setViewedVersion(null);
      setSelectedSlide(1);
      keep(saved);
      notify.info("Listo: volviste a esa versión.");
    } catch (versionError) {
      fail(`goBackTo(${olderVersion})`, versionError);
    }
  }

  async function redo(): Promise<void> {
    if (!piece || hasUnsavedComment()) return;
    if (!pendingCount) {
      notify.info("Dejá al menos un comentario, así Claude sabe qué cambiar.", UNSAVED_NOTICE_MS);
      return;
    }
    if (await claude.send(redoRequest(piece))) await setStatus("hacer_de_nuevo");
  }
  async function approve(): Promise<void> {
    if (hasUnsavedComment()) return;
    if (await setStatus("aprobado")) notify.info("Aprobada. Ya la podés descargar.");
  }
  async function downloadAll(): Promise<void> {
    if (!piece) return;
    const files = piece.placas ?? [];
    const base = downloadBaseName(piece.titulo ?? "");
    notify.info(`Descargando ${plural(files.length, "placa")}…`, NOTICE_MS);
    try {
      await downloadSlides(files, base);
      notify.info(
        "Listo: están en tu carpeta de descargas. Si el navegador pregunta, permití descargar varios archivos.",
        LONG_NOTICE_MS,
      );
    } catch (downloadError) {
      console.error(`PieceView:downloadAll failed (pieza ${id})`, downloadError);
      notify.error(downloadError instanceof Error ? downloadError.message : String(downloadError));
    }
  }

  /**
   * The piece, once Reloop answered it.
   *
   * @param shown the piece.
   * @returns its view.
   */
  const renderPiece = (shown: StudioPiece) => {
    const working = shown.trabajando;
    return (
      <>
        <h1 className="mt-0.5 mb-2 display-title text-[32px] leading-[1.02] [overflow-wrap:anywhere] sm:text-[38px]">
          {shown.titulo || "Sin título"}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <KindPill kind={shown.tipo} />
          <StatusChip status={shown.estado ?? null} working={!!working} />
          {versions.length > 1 ? (
            <SelectField
              compact
              aria-label="Versión"
              value={String(olderVersion ?? shown.version)}
              options={versions.map((each) => ({
                value: String(each),
                label: `Versión ${each}${each === shown.version ? " (la última)" : ""}`,
              }))}
              onValueChange={(next) => {
                if (hasUnsavedComment()) return;
                const chosen = Number(next);
                setViewedVersion(chosen === shown.version ? null : chosen);
                setSelectedSlide(1);
              }}
            />
          ) : (
            <span>Versión {shown.version}</span>
          )}
          <span>· {plural(slides.length, "placa")}</span>
        </div>
        {claude.status}
        {working && !claude.status ? (
          <Notice
            tone="warning"
            className="mt-3.5 mb-2.5"
            title={
              <span className="font-normal">
                <b className="font-semibold">Claude está trabajando.</b> {working.que ?? ""}
              </span>
            }
          />
        ) : null}
        <Tabs activationMode="manual" value={String(slideNumber)} onValueChange={(next) => chooseSlide(Number(next))}>
          {/* ReUI's row is as tall as a text tab (h-8): the slides' thumbnails take their own height */}
          <TabsList
            aria-label="Placas"
            className="gap-2.5 overflow-x-auto border-b-0 px-0.5 pt-[18px] pb-2.5 [scrollbar-width:thin] group-data-horizontal/tabs:h-auto"
          >
            {slides.map((each, index) => {
              const number = index + 1;
              return (
                <TabsTrigger
                  // the slides of a version keep their order: the number is the slide
                  key={number}
                  value={String(number)}
                  aria-label={`Placa ${number}`}
                  className="h-auto w-[74px] rounded-lg border-2 border-transparent p-0 after:hidden data-active:border-foreground"
                  style={{ aspectRatio }}
                >
                  <SlideMedia
                    slide={each}
                    aspectRatio={aspectRatio}
                    className="size-full rounded-md bg-muted object-cover"
                  />
                  <Badge variant="invert" radius="full" className="absolute top-[5px] left-[5px]">
                    {number}
                  </Badge>
                  {slideHasPending(number) ? (
                    <u
                      aria-hidden="true"
                      className="absolute top-[5px] right-[5px] size-2.5 rounded-full bg-warning ring-2 ring-background"
                    />
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        <div className="mt-2 grid grid-cols-1 items-start gap-6 min-[861px]:grid-cols-[minmax(0,1fr)_340px]">
          {/* the toolbar measures this column: under 600 px only its icons stay */}
          <div className="@container/slide-canvas flex min-w-0 flex-col items-center gap-2.5">
            {olderVersion === null && slide ? <MarksToolbar marks={marks} /> : null}
            <div className="relative isolate w-full max-w-[360px] overflow-hidden rounded-xl bg-muted shadow-md min-[861px]:max-w-[420px]">
              <SlideMedia slide={slide} big={olderVersion === null} aspectRatio={aspectRatio} />
              {olderVersion === null && slide ? (
                <MarksLayer
                  marks={marks}
                  others={slideComments
                    .filter((comment) => !comment.resuelto && comment.draw?.length)
                    .map((comment) => ({ draw: comment.draw ?? [], color: comment.color }))}
                />
              ) : null}
            </div>
            <p className="m-0 text-center text-[13px] [overflow-wrap:anywhere] text-muted-foreground">
              Placa {slideNumber} de {slides.length}
              {slide?.a_mano ? ` · en Instagram le sumás: ${slide.a_mano}` : ""}
            </p>
          </div>
          <div className="min-w-0 divide-y divide-border [&>section]:py-5 [&>section:first-child]:pt-0">
            {olderVersion === null ? (
              <section>
                <h3 className={BLOCK_TITLE}>Placa {slideNumber}</h3>
                <p className="text-[13px] text-muted-foreground">
                  Marcá encima lo que cambiarías y escribilo acá. Claude lo lee cuando toques «Hacer de nuevo».
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  <AutoGrowTextarea
                    ref={commentBoxRef}
                    aria-label={`Tu comentario sobre la placa ${slideNumber}`}
                    placeholder="¿Qué cambiarías en esta placa?"
                    value={commentText}
                    onChange={(event) => setCommentText(event.currentTarget.value)}
                  />
                  <div className="flex gap-2">
                    <Button
                      variant={dictation.recording ? "destructive" : "outline"}

                      onClick={() => void dictation.toggle()}
                    >
                      <Mic aria-hidden="true" />
                      {dictation.recording ? "Terminar" : "Dictar"}
                    </Button>
                    <Button
                      variant="default"
                      className="ml-auto"
                      disabled={commentChange.isPending}
                      onClick={() => void saveComment()}
                    >
                      Guardar comentario
                    </Button>
                  </div>
                  {dictation.hint === "transcribing" ? (
                    <p className="text-[13px] text-muted-foreground">Pasando a texto…</p>
                  ) : null}
                </div>
                <div className="mt-3.5 flex flex-col">
                  {slideComments.length ? (
                    slideComments.map((comment) => (
                      <CommentRow key={comment.id} comment={comment} onDelete={() => void deleteComment(comment)} />
                    ))
                  ) : (
                    <p className="text-[13px] text-muted-foreground">Sin comentarios en esta placa.</p>
                  )}
                </div>
              </section>
            ) : (
              <section>
                <h3 className={BLOCK_TITLE}>Estás viendo la versión {olderVersion}</h3>
                <p className="mb-2.5 text-sm leading-normal text-muted-foreground">
                  Si te gustaba más esta, volvé a ella: queda como una versión nueva para revisar.
                </p>
                <Button
                  variant="default"

                  disabled={versionReturn.isPending}
                  onClick={() => void goBackToViewed()}
                >
                  Volver a la versión {olderVersion}
                </Button>
              </section>
            )}
            {shown.copy ? (
              <section>
                <h3 className={BLOCK_TITLE}>Texto de la publicación</h3>
                <p className="mt-1.5 mb-2.5 text-sm leading-normal [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {shown.copy}
                </p>
                <Button variant="outline" size="sm" onClick={() => void copyAndSay(shown.copy ?? "", "Texto copiado.")}>
                  Copiar el texto
                </Button>
              </section>
            ) : null}
          </div>
        </div>
        <div className="sticky bottom-0 z-(--layer-page-floating) -mx-1 mt-7 flex flex-wrap items-center justify-end gap-2.5 bg-[linear-gradient(transparent,var(--background)_18px)] px-1 pt-3.5 pb-[calc(14px+env(safe-area-inset-bottom))] max-sm:justify-stretch">
          {shown.estado === "hacer_de_nuevo" ? (
            claude.status ? null : (
              <>
                <Button
                  variant="outline"
                  size="lg"
                  className={FOOTER_BUTTON}
                  disabled={statusChange.isPending}
                  onClick={() => void setStatus("revisar")}
                >
                  Volver a Revisar
                </Button>
                <Button
                  variant="default"
                  size="lg"
                  className={FOOTER_BUTTON}
                  disabled={claude.sending}
                  onClick={() => void claude.send(redoRequest(shown))}
                >
                  Pedírselo a Claude
                </Button>
              </>
            )
          ) : shown.estado === "aprobado" ? (
            <>
              <FooterText>
                Aprobada. Descargá las placas y publicalas desde Instagram. También están en tu carpeta 3 Edited ›
                Estudio.
              </FooterText>
              <Button
                variant="outline"
                size="lg"
                className={FOOTER_BUTTON}
                disabled={statusChange.isPending}
                onClick={() => void setStatus("revisar")}
              >
                Volver a Revisar
              </Button>
              <Button variant="default" size="lg" className={FOOTER_BUTTON} onClick={() => void downloadAll()}>
                Descargar todo
              </Button>
            </>
          ) : (
            <>
              <FooterText>
                {pendingCount
                  ? `${plural(pendingCount, "comentario")} para Claude.`
                  : "Marcá y comentá lo que cambiarías, o aprobala si ya está."}
              </FooterText>
              <Button
                variant="outline"
                size="lg"
                className={FOOTER_BUTTON}
                disabled={statusChange.isPending || claude.sending}
                onClick={() => void redo()}
              >
                Hacer de nuevo
              </Button>
              <Button
                variant="default"
                size="lg"
                className={FOOTER_BUTTON}
                disabled={statusChange.isPending || claude.sending}
                onClick={() => void approve()}
              >
                Aprobar
              </Button>
            </>
          )}
        </div>
      </>
    );
  };

  const isMissing = query.error instanceof ApiError && query.error.status === 404;

  return (
    <>
      <Link
        to="/studio"
        hash={HOME_HASH}
        className="inline-flex min-h-11 items-center text-sm text-muted-foreground no-underline hover:text-foreground"
      >
        ‹ Estudio
      </Link>
      {piece ? (
        renderPiece(piece)
      ) : query.isError && isMissing ? (
        <Notice tone="error" title="Esa pieza ya no está." />
      ) : query.isError ? (
        <ApiErrorNotice title="No se pudo abrir la pieza." error={query.error} />
      ) : (
        <p className="text-muted-foreground">Abriendo la pieza…</p>
      )}
    </>
  );
}

/** The footer's sentence: what the status means, to the left of its buttons (above them on the phone). */
function FooterText({ children }: { children: string | string[] }) {
  return (
    <p className="mr-auto max-w-[430px] text-[13.5px] leading-[1.4] text-muted-foreground max-sm:basis-full">
      {children}
    </p>
  );
}

/**
 * A comment of the slide: who, its color, whether Claude fixed it, how many marks, its text and «Borrar».
 *
 * @param props the comment and what «Borrar» does.
 * @returns the row.
 */
function CommentRow({ comment, onDelete }: { comment: StudioComment; onDelete: () => void }) {
  return (
    <div
      className={cn(
        "border-t border-border py-2.5 text-sm leading-[1.45] [overflow-wrap:anywhere]",
        comment.resuelto && "opacity-55",
      )}
    >
      <header className="mb-[3px] flex items-center gap-2 text-xs text-muted-foreground">
        <i
          aria-hidden="true"
          className="size-2 flex-none rounded-full"
          style={{ background: comment.color || DEFAULT_COMMENT_COLOR }}
        />
        <span>
          {comment.name ?? ""}
          {comment.resuelto ? " · lo arregló Claude" : ""}
          {comment.draw?.length ? ` · ${plural(comment.draw.length, "marca")}` : ""}
        </span>
        {comment.resuelto ? null : (
          <Button variant="destructive" size="xs" className="ml-auto" onClick={onDelete}>
            Borrar
          </Button>
        )}
      </header>
      <p className="whitespace-pre-wrap">{comment.text || "(solo marcas)"}</p>
    </div>
  );
}
