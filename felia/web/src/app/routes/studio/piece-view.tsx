/**
 * One piece, slide by slide (`/studio#/pieza/<id>`): the strip of slides, the slide with the marks over it, its
 * comments and the box to write one (or dictate it), the post's text, the older versions (and going back to one), and
 * the bar at the bottom with what the status allows: «Hacer de nuevo» (Claude redoes it with the comments),
 * «Aprobar», «Volver a Revisar», «Copiar el pedido» and «Descargar todo». A new version from Claude shows by itself.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { STUDIO_KEYS, studioChanges, studioPieceQuery, type StudioCommentDraft } from "../../api/queries/studio.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { copyText } from "../library/library-actions.ts";
import type { Toaster } from "../library/toaster.tsx";
import { createDictation } from "../video/comments/dictation.ts";
import { MarksLayer, MarksToolbar, createSlideMarks } from "./slide-marks.tsx";
import {
  HOME_HASH,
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
import { KindPill, MicIcon, StatusChip } from "./studio-ui.tsx";
import styles from "./studio.module.css";

const NOTICE_MS = 5000;
const LONG_NOTICE_MS = 7000;
/** The downloads go one by one, with this pause, so the browser takes them all. */
const DOWNLOAD_GAP_MS = 450;
const DOWNLOAD_URL_LIFETIME_MS = 4000;
/** The color of a comment that comes without one. */
const DEFAULT_COMMENT_COLOR = "#22C55E";

const rawUrl = (id: string): string => `/raw/${encodeURIComponent(id)}`;
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A slide's image or video. Without a file, an empty box with the slide's shape.
 *
 * @param props the slide, whether it is the big one (a video gets its controls) and its shape.
 * @returns the media.
 */
function SlideMedia(props: { slide: StudioSlide | null; big?: boolean; aspectRatio: string }): JSX.Element {
  return (
    <Switch fallback={<div style={{ "aspect-ratio": props.aspectRatio }} />}>
      <Match when={props.slide?.archivo && props.slide.mime === "video/mp4" ? props.slide.archivo : null}>
        {(file) => <video src={rawUrl(file())} muted playsinline preload="metadata" loop controls={!!props.big} />}
      </Match>
      <Match when={props.slide?.archivo}>
        {(file) => <img src={rawUrl(file())} alt="" loading={props.big ? undefined : "lazy"} />}
      </Match>
    </Switch>
  );
}

/**
 * The piece's view.
 *
 * @param props the piece, the page's toasts and how to say which tab the piece is.
 * @returns the view.
 */
export function PieceView(props: {
  id: string;
  toaster: Toaster;
  onPieceMode: (mode: StudioMode) => void;
}): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const id = untrack(() => props.id); // the page mounts one view per piece
  const query = useQuery(() => studioPieceQuery(api, id));
  // The last piece Felia answered: a failed refetch keeps it on screen (the next one, 5 s later, tries again).
  const piece = createMemo<StudioPiece | undefined>((previous) => (query.isSuccess ? query.data : previous));

  const [selectedSlide, setSelectedSlide] = createSignal(1);
  const [viewedVersion, setViewedVersion] = createSignal<number | null>(null);
  let commentBox: HTMLTextAreaElement | undefined;
  const marks = createSlideMarks((text) => props.toaster.show(text));

  const versions = createMemo(() => (piece() ? versionNumbers(piece()!) : []));
  /** The older version being viewed, while the piece still keeps it. */
  const olderVersion = createMemo(() => {
    const viewed = viewedVersion();
    const current = piece();
    return current && viewed !== null && viewed !== current.version && versions().includes(viewed) ? viewed : null;
  });
  const slides = createMemo(() => (piece() ? slidesOf(piece()!, olderVersion()) : []));
  const slideNumber = createMemo(() => (selectedSlide() > slides().length ? 1 : selectedSlide()));
  const slide = createMemo(() => slides()[slideNumber() - 1] ?? null);
  const aspectRatio = createMemo(() => aspectRatioOf(piece()?.tipo ?? null));
  const slideComments = createMemo(() => (piece() ? commentsOfSlide(piece()!, slideNumber()) : []));
  const pendingCount = createMemo(() => (piece() ? pendingCommentCount(piece()!) : 0));
  const slideHasPending = (number: number): boolean =>
    !olderVersion() && !!piece() && commentsOfSlide(piece()!, number).some((comment) => !comment.resuelto);

  const resetDraft = (): void => {
    if (commentBox) commentBox.value = "";
    marks.clear();
    marks.setTool(null);
  };

  // The piece's tab is marked in the header.
  createEffect(
    () => piece()?.tipo,
    (kind) => {
      if (kind) props.onPieceMode(kind);
    },
  );
  // A new version from Claude: back to the first slide of the new one.
  let ownVersion: number | null = null; // a version this page made (going back to an older one) is not news
  createEffect(
    () => piece()?.version,
    (version, previous) => {
      if (version === undefined || previous === undefined || version === previous) return;
      setSelectedSlide(1);
      setViewedVersion(null);
      resetDraft();
      if (version === ownVersion) ownVersion = null;
      else props.toaster.show(`Llegó la versión ${version}: revisala.`, NOTICE_MS);
    },
  );

  // ---- changes: each answers the whole piece, which goes into the query
  const keep = (saved: StudioPiece): void => {
    queryClient.setQueryData(STUDIO_KEYS.piece(id), saved);
    void queryClient.invalidateQueries({ queryKey: STUDIO_KEYS.pieces });
  };
  const fail = (what: string, error: unknown): void => {
    console.error(`PieceView:${what} failed (pieza ${id})`, error);
    props.toaster.error(messageForPerson(error));
  };
  const statusChange = useMutation(() => ({
    mutationKey: ["studio", "status", id],
    mutationFn: (status: PieceStatus) => studioChanges.setStatus(api, id, status),
  }));
  const commentChange = useMutation(() => ({
    mutationKey: ["studio", "comment", id],
    mutationFn: (draft: StudioCommentDraft) => studioChanges.comment(api, id, draft),
  }));
  const commentDeletion = useMutation(() => ({
    mutationKey: ["studio", "deleteComment", id],
    mutationFn: (commentId: string) => studioChanges.deleteComment(api, id, commentId),
  }));
  const versionReturn = useMutation(() => ({
    mutationKey: ["studio", "goBack", id],
    mutationFn: (version: number) => studioChanges.goBackTo(api, id, version),
  }));

  async function setStatus(status: PieceStatus): Promise<boolean> {
    try {
      keep((await statusChange.mutate(status)).pieza);
      return true;
    } catch (statusError) {
      fail(`setStatus(${status})`, statusError);
      return false;
    }
  }

  /** Whether there is a comment or a mark not saved yet; if so, says so. */
  function hasUnsavedComment(): boolean {
    if (!marks.shapes().length && !marks.textField() && !commentBox?.value.trim()) return false;
    props.toaster.show("Guardá el comentario de esta placa antes de pasar a otra (o borralo).", 4000);
    return true;
  }
  const chooseSlide = (number: number): void => {
    if (number === slideNumber() || hasUnsavedComment()) return;
    setSelectedSlide(number);
  };

  async function saveComment(): Promise<void> {
    const text = commentBox?.value.trim() ?? "";
    const draw = marks.shapes();
    if (!text && !draw.length) {
      commentBox?.focus();
      props.toaster.show("Escribí qué cambiarías o marcá la placa.");
      return;
    }
    if (dictation.recording()) dictation.stop();
    try {
      keep((await commentChange.mutate({ placa: slideNumber(), text, draw, name: readOwnerName() })).pieza);
      resetDraft();
      props.toaster.show("Comentario guardado.");
    } catch (commentError) {
      fail("saveComment", commentError);
    }
  }
  async function deleteComment(comment: StudioComment): Promise<void> {
    try {
      keep((await commentDeletion.mutate(comment.id)).pieza);
    } catch (deleteError) {
      fail(`deleteComment(${comment.id})`, deleteError);
    }
  }
  async function goBackToViewed(): Promise<void> {
    const version = olderVersion();
    if (version === null) return;
    try {
      const saved = (await versionReturn.mutate(version)).pieza;
      ownVersion = saved.version;
      setViewedVersion(null);
      setSelectedSlide(1);
      keep(saved);
      props.toaster.show("Listo: volviste a esa versión.");
    } catch (versionError) {
      fail(`goBackTo(${version})`, versionError);
    }
  }

  async function copyAndSay(text: string, said: string, durationMs?: number): Promise<void> {
    if (await copyText(text)) props.toaster.show(said, durationMs);
    else props.toaster.error("El navegador no dejó copiar. Probá de nuevo.");
  }
  async function redo(): Promise<void> {
    const current = piece();
    if (!current || hasUnsavedComment()) return;
    if (!pendingCount()) {
      props.toaster.show("Dejá al menos un comentario, así Claude sabe qué cambiar.", 4000);
      return;
    }
    if (!(await setStatus("hacer_de_nuevo"))) return;
    await copyAndSay(
      redoRequest(current),
      "Listo. Si Claude está mirando Felia, arranca solo. Si no, pegale el pedido (ya está copiado).",
      LONG_NOTICE_MS,
    );
  }
  async function approve(): Promise<void> {
    if (hasUnsavedComment()) return;
    if (await setStatus("aprobado")) props.toaster.show("Aprobada. Ya la podés descargar.");
  }
  async function downloadAll(): Promise<void> {
    const current = piece();
    if (!current) return;
    const files = current.placas ?? [];
    const base = downloadBaseName(current.titulo ?? "");
    props.toaster.show(`Descargando ${plural(files.length, "placa")}…`, NOTICE_MS);
    try {
      for (const [index, each] of files.entries()) {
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
      props.toaster.show(
        "Listo: están en tu carpeta de descargas. Si el navegador pregunta, permití descargar varios archivos.",
        LONG_NOTICE_MS,
      );
    } catch (downloadError) {
      console.error(`PieceView:downloadAll failed (pieza ${id})`, downloadError);
      props.toaster.error(downloadError instanceof Error ? downloadError.message : String(downloadError));
    }
  }

  const dictation = createDictation({
    target: () => ({
      read: () => commentBox?.value ?? "",
      write: (text) => {
        if (commentBox) commentBox.value = text;
      },
      focus: () => commentBox?.focus(),
    }),
    canStart: () => true,
    onStart: () => undefined,
    transcribe: async (audio) => (await api.send<{ text?: string }>("POST", "/api/dictate", audio)).text ?? "",
    notify: (text) => props.toaster.show(text, NOTICE_MS),
  });

  const isMissing = () => query.error instanceof ApiError && query.error.status === 404;

  return (
    <>
      <Link to="/studio" hash={HOME_HASH} class={styles.back}>
        ‹ Estudio
      </Link>
      <Switch>
        <Match when={piece()}>{renderPiece()}</Match>
        <Match when={query.isError && isMissing()}>
          <div role="alert" class={styles.errorNote}>
            Esa pieza ya no está.
          </div>
        </Match>
        <Match when={query.isError}>
          <ApiErrorNotice title="No se pudo abrir la pieza." error={query.error} />
        </Match>
        <Match when={true}>
          <p class={styles.muted}>Abriendo la pieza…</p>
        </Match>
      </Switch>
    </>
  );

  /** The piece, once Felia answered it (only rendered while {@link piece} has a value). */
  function renderPiece(): JSX.Element {
    return (
      <>
        <h1 class={styles.pieceTitle}>{piece()?.titulo || "Sin título"}</h1>
        <div class={styles.meta}>
          <KindPill kind={piece()!.tipo} />
          <StatusChip status={piece()?.estado ?? null} working={!!piece()?.trabajando} />
          <Show when={versions().length > 1} fallback={<span>Versión {piece()?.version}</span>}>
            <select
              class={styles.metaSelect}
              aria-label="Versión"
              value={String(olderVersion() ?? piece()?.version)}
              onChange={(event) => {
                const version = Number(event.currentTarget.value);
                setViewedVersion(version === piece()?.version ? null : version);
                setSelectedSlide(1);
              }}
            >
              <For each={versions()}>
                {(version) => (
                  <option value={String(version)} selected={version === (olderVersion() ?? piece()?.version)}>
                    Versión {version}
                    {version === piece()?.version ? " (la última)" : ""}
                  </option>
                )}
              </For>
            </select>
          </Show>
          <span>· {plural(slides().length, "placa")}</span>
        </div>
        <Show when={piece()?.trabajando}>
          {(working) => (
            <div class={styles.working}>
              <span>
                <b>Claude está trabajando.</b> {working().que ?? ""}
              </span>
            </div>
          )}
        </Show>
        <div class={styles.strip} role="tablist" aria-label="Placas">
          <For each={slides()}>
            {(each, index) => (
              <button
                type="button"
                role="tab"
                class={`${styles.mini} ${index() + 1 === slideNumber() ? styles.miniOn : ""}`}
                aria-label={`Placa ${index() + 1}`}
                aria-selected={index() + 1 === slideNumber() ? "true" : "false"}
                style={{ "aspect-ratio": aspectRatio() }}
                onClick={() => chooseSlide(index() + 1)}
              >
                <SlideMedia slide={each} aspectRatio={aspectRatio()} />
                <em>{index() + 1}</em>
                <Show when={slideHasPending(index() + 1)}>
                  <u aria-hidden="true" />
                </Show>
              </button>
            )}
          </For>
        </div>
        <div class={styles.zone}>
          <div class={styles.canvas}>
            <Show when={olderVersion() === null && slide()}>
              <MarksToolbar marks={marks} />
            </Show>
            <div class={styles.slideBox}>
              <SlideMedia slide={slide()} big={olderVersion() === null} aspectRatio={aspectRatio()} />
              <Show when={olderVersion() === null && slide()}>
                <MarksLayer
                  marks={marks}
                  others={slideComments()
                    .filter((comment) => !comment.resuelto && comment.draw?.length)
                    .map((comment) => ({ draw: comment.draw ?? [], color: comment.color }))}
                />
              </Show>
            </div>
            <p class={styles.slideCaption}>
              Placa {slideNumber()} de {slides().length}
              {slide()?.a_mano ? ` · en Instagram le sumás: ${slide()?.a_mano}` : ""}
            </p>
          </div>
          <div class={styles.side}>
            <Show
              when={olderVersion() === null}
              fallback={
                <section class={styles.block}>
                  <h3 class={styles.blockTitle}>Estás viendo la versión {olderVersion()}</h3>
                  <p class={`${styles.muted} ${styles.blockText}`}>
                    Si te gustaba más esta, volvé a ella: queda como una versión nueva para revisar.
                  </p>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.buttonInk}`}
                    disabled={versionReturn.isPending}
                    onClick={() => void goBackToViewed()}
                  >
                    Volver a la versión {olderVersion()}
                  </button>
                </section>
              }
            >
              <section class={styles.block}>
                <h3 class={styles.blockTitle}>Placa {slideNumber()}</h3>
                <p class={`${styles.muted} ${styles.small}`}>
                  Marcá encima lo que cambiarías y escribilo acá. Claude lo lee cuando toques «Hacer de nuevo».
                </p>
                <div class={styles.write}>
                  <textarea
                    ref={(element) => (commentBox = element)}
                    class={styles.commentField}
                    aria-label={`Tu comentario sobre la placa ${slideNumber()}`}
                    placeholder="¿Qué cambiarías en esta placa?"
                  />
                  <div class={styles.writeActions}>
                    <button type="button" class={styles.button} onClick={() => void dictation.toggle()}>
                      <MicIcon />
                      {dictation.recording() ? "Terminar" : "Dictar"}
                    </button>
                    <button
                      type="button"
                      class={`${styles.button} ${styles.buttonInk} ${styles.pushRight}`}
                      disabled={commentChange.isPending}
                      onClick={() => void saveComment()}
                    >
                      Guardar comentario
                    </button>
                  </div>
                  <Show when={dictation.hint() === "transcribing"}>
                    <p class={`${styles.muted} ${styles.small}`}>Pasando a texto…</p>
                  </Show>
                </div>
                <div class={styles.comments}>
                  <For
                    each={slideComments()}
                    keyed={(comment) => comment.id}
                    fallback={<p class={`${styles.muted} ${styles.small}`}>Sin comentarios en esta placa.</p>}
                  >
                    {(comment) => (
                      <div class={`${styles.comment} ${comment().resuelto ? styles.commentResolved : ""}`}>
                        <header>
                          <i style={{ background: comment().color || DEFAULT_COMMENT_COLOR }} aria-hidden="true" />
                          <span>
                            {comment().name ?? ""}
                            {comment().resuelto ? " · lo arregló Claude" : ""}
                            {comment().draw?.length ? ` · ${plural(comment().draw!.length, "marca")}` : ""}
                          </span>
                          <Show when={!comment().resuelto}>
                            <button
                              type="button"
                              class={styles.deleteLink}
                              onClick={() => void deleteComment(comment())}
                            >
                              Borrar
                            </button>
                          </Show>
                        </header>
                        <p class={styles.commentText}>{comment().text || "(solo marcas)"}</p>
                      </div>
                    )}
                  </For>
                </div>
              </section>
            </Show>
            <Show when={piece()?.copy}>
              {(postText) => (
                <section class={styles.block}>
                  <h3 class={styles.blockTitle}>Texto de la publicación</h3>
                  <p class={styles.postText}>{postText()}</p>
                  <button
                    type="button"
                    class={`${styles.button} ${styles.buttonSmall}`}
                    onClick={() => void copyAndSay(postText(), "Texto copiado.")}
                  >
                    Copiar el texto
                  </button>
                </section>
              )}
            </Show>
          </div>
        </div>
        <div class={styles.footer}>
          <Switch
            fallback={
              <>
                <p>
                  {pendingCount()
                    ? `${plural(pendingCount(), "comentario")} para Claude.`
                    : "Marcá y comentá lo que cambiarías, o aprobala si ya está."}
                </p>
                <button
                  type="button"
                  class={styles.button}
                  disabled={statusChange.isPending}
                  onClick={() => void redo()}
                >
                  Hacer de nuevo
                </button>
                <button
                  type="button"
                  class={`${styles.button} ${styles.buttonPrimary}`}
                  disabled={statusChange.isPending}
                  onClick={() => void approve()}
                >
                  Aprobar
                </button>
              </>
            }
          >
            <Match when={piece()?.estado === "hacer_de_nuevo"}>
              <p>
                Le pediste a Claude que la haga de nuevo. Si está mirando Felia, arranca solo. Si no, pegale el pedido
                en el chat.
              </p>
              <button
                type="button"
                class={styles.button}
                disabled={statusChange.isPending}
                onClick={() => void setStatus("revisar")}
              >
                Volver a Revisar
              </button>
              <button
                type="button"
                class={`${styles.button} ${styles.buttonPrimary}`}
                onClick={() => void copyAndSay(redoRequest(piece()!), "Copiado: pegalo en el chat de Claude.")}
              >
                Copiar el pedido
              </button>
            </Match>
            <Match when={piece()?.estado === "aprobado"}>
              <p>
                Aprobada. Descargá las placas y publicalas desde Instagram. También están en tu carpeta 3 Editados ›
                Estudio.
              </p>
              <button
                type="button"
                class={styles.button}
                disabled={statusChange.isPending}
                onClick={() => void setStatus("revisar")}
              >
                Volver a Revisar
              </button>
              <button
                type="button"
                class={`${styles.button} ${styles.buttonPrimary}`}
                onClick={() => void downloadAll()}
              >
                Descargar todo
              </button>
            </Match>
          </Switch>
        </div>
      </>
    );
  }
}
