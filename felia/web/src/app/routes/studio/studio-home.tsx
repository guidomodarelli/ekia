/**
 * The Studio's home for one tab (stories or carousels): where the piece comes from (one of your videos, a topic, or
 * another creator's captures), the idea in the box at the bottom (written or dictated), which copies the request for
 * Claude, and the pieces you already have. While a copied request waits, the first piece that arrives opens by itself.
 */
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery, type LibraryVideo } from "../../api/queries/library.ts";
import { STUDIO_KEYS, studioPiecesQuery, uploadCapture } from "../../api/queries/studio.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { copyText } from "../library/library-actions.ts";
import type { Toaster } from "../library/toaster.tsx";
import { createDictation } from "../video/comments/dictation.ts";
import { TOUCH_QUERY, mediaMatches } from "../video/model/media-query.ts";
import {
  SOURCES,
  aspectRatioOf,
  buildRequest,
  isRequestWaiting,
  newPieceForRequest,
  pieceHash,
  type PendingRequest,
  type StudioMode,
  type StudioPieceRow,
  type StudioSource,
} from "./studio-model.ts";
import {
  readAuthor,
  readCaptures,
  readDraft,
  readPendingRequest,
  readSource,
  readVideo,
  writeAuthor,
  writeCaptures,
  writeDraft,
  writePendingRequest,
  writeSource,
  writeVideo,
} from "./studio-storage.ts";
import { MicIcon, SendIcon, StatusChip, StopIcon } from "./studio-ui.tsx";
import styles from "./studio.module.css";

/** Up to this many captures of another creator. */
const MAX_CAPTURES = 10;
const CAPTURE_TYPES = /^image\/(jpeg|png|webp)$/;
/** The box grows with the text up to this share of the screen. */
const IDEA_MAX_SCREEN_SHARE = 0.38;
const IDEA_LINE_PX = 24;
/** The box's vertical padding, taken off its scroll height to fit it. */
const IDEA_PADDING_PX = 26;
const COPIED_TOAST_MS = 6000;

/** The box's hint while dictating and after. */
const DICTATION_NOTES = {
  listening: "Contá tu idea. Cuando termines, tocá el cuadrado.",
  transcribing: "Pasando a texto…",
  review: "Revisá la idea y tocá la flecha para copiar el pedido.",
} as const;

function placeholderFor(source: StudioSource, mode: StudioMode): string {
  if (source === "video") return "Qué tomar del video (opcional)…";
  if (source === "inspirado") return "De qué va el tuyo…";
  return mode === "carrusel" ? "Qué querés enseñar…" : "De qué querés hablar…";
}

/**
 * The home of one tab.
 *
 * @param props the tab, the page's toasts and how to open a piece (with its tab).
 * @returns the home.
 */
export function StudioHome(props: {
  mode: StudioMode;
  toaster: Toaster;
  onOpenPiece: (piece: StudioPieceRow) => void;
}): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const mode = untrack(() => props.mode); // the page mounts one home per tab
  const isCarousel = mode === "carrusel";
  const pieces = useQuery(() => studioPiecesQuery(api));
  const videos = useQuery(() => videosQuery(api));
  // Memos: the handlers read them outside a tracking scope, where the queries' own fields can be stale. A failed
  // refetch keeps the last list (the next one, 5 s later, tries again).
  const pieceList = createMemo<StudioPieceRow[] | null>((previous) =>
    pieces.isSuccess ? pieces.data : (previous ?? null),
  );
  const videoList = createMemo((): LibraryVideo[] => (videos.isSuccess ? videos.data : []));
  /** This tab's pieces, the newest first (Felia lists them oldest first). */
  const ownPieces = createMemo(() => {
    const ofThisTab = (pieceList() ?? []).filter((piece) => piece.tipo === mode);
    // oxlint-disable-next-line unicorn/no-array-reverse -- reverses the filter's own copy; toReversed needs the ES2023 lib (tsconfig: ES2022)
    return ofThisTab.reverse();
  });

  const [source, setSourceSignal] = createSignal<StudioSource>(readSource(mode));
  const [vid, setVid] = createSignal(readVideo());
  const [captureIds, setCaptureIds] = createSignal<string[]>(readCaptures(mode));
  const [uploading, setUploading] = createSignal(0);
  const [dragOver, setDragOver] = createSignal(false);
  const [author, setAuthor] = createSignal(readAuthor());
  const [idea, setIdea] = createSignal(readDraft(mode));
  const [note, setNote] = createSignal("");
  const [pendingRequest, setPendingRequest] = createSignal<PendingRequest | null>(readPendingRequest());
  let ideaBox: HTMLTextAreaElement | undefined;
  let videoPicker: HTMLSelectElement | undefined;

  const fitIdeaBox = (): void => {
    if (!ideaBox) return;
    ideaBox.style.height = `${IDEA_LINE_PX}px`;
    ideaBox.style.height = `${Math.min(ideaBox.scrollHeight - IDEA_PADDING_PX, innerHeight * IDEA_MAX_SCREEN_SHARE)}px`;
  };
  const writeIdea = (text: string): void => {
    if (ideaBox) ideaBox.value = text;
    setIdea(text);
    writeDraft(mode, text);
    fitIdeaBox();
  };

  const dictation = createDictation({
    target: () => ({ read: () => ideaBox?.value ?? "", write: writeIdea, focus: () => ideaBox?.focus() }),
    canStart: () => true,
    onStart: () => setNote(DICTATION_NOTES.listening),
    transcribe: async (audio) => (await api.send<{ text?: string }>("POST", "/api/dictate", audio)).text ?? "",
    notify: (text) => props.toaster.show(text, COPIED_TOAST_MS),
  });
  createEffect(
    () => dictation.hint(),
    (hint, previous) => {
      if (hint === "transcribing") setNote(DICTATION_NOTES.transcribing);
      else if (hint === null && previous) setNote(ideaBox?.value.trim() ? DICTATION_NOTES.review : "");
    },
  );

  /** What the box can do now: send the request, or dictate the idea. */
  const canSend = (): boolean => !!idea().trim() || (source() === "video" && !!vid());
  const roundButtonLabel = (): string =>
    dictation.recording() ? "Terminar" : canSend() ? "Copiar el pedido para Claude" : "Dictar tu idea";

  const chooseSource = (next: StudioSource): void => {
    setSourceSignal(next);
    writeSource(mode, next);
    ideaBox?.focus();
  };

  // ---- the request
  const waiting = createMemo(() => {
    const request = pendingRequest();
    return isRequestWaiting(request, Date.now()) ? request : null;
  });
  const forgetRequest = (): void => {
    writePendingRequest(null);
    setPendingRequest(null);
  };
  async function copyRequest(): Promise<void> {
    // read from the fields: a signal written in this same event still holds its previous value until the next flush
    const chosenVid = videoPicker?.value ?? vid();
    const result = buildRequest({
      mode,
      source: source(),
      idea: ideaBox?.value ?? idea(),
      video: videoList().find((video) => video.vid === chosenVid) ?? null,
      captureIds: captureIds(),
      author: author(),
    });
    if (!result.ok) {
      if (result.focusIdea) ideaBox?.focus();
      props.toaster.show(result.problem);
      return;
    }
    if (!(await copyText(result.text))) {
      props.toaster.error("El navegador no dejó copiar el pedido. Probá de nuevo.");
      return;
    }
    const request: PendingRequest = {
      t: Date.now(),
      modo: mode,
      p: result.text,
      conocidos: pieceList()?.map((piece) => piece.id) ?? null, // null: the list has not arrived yet
    };
    writePendingRequest(request);
    setPendingRequest(request);
    writeIdea("");
    setNote("");
    if (source() === "inspirado") {
      setCaptureIds([]);
      writeCaptures(mode, []);
    }
    props.toaster.show("Copiado: pegalo en el chat de Claude. Lo que arme aparece acá solo.", COPIED_TOAST_MS);
    void queryClient.invalidateQueries({ queryKey: STUDIO_KEYS.pieces });
  }
  const copyAgain = async (): Promise<void> => {
    const request = waiting();
    if (!request) return;
    if (await copyText(request.p)) props.toaster.show("Copiado otra vez.");
    else props.toaster.error("El navegador no dejó copiar el pedido. Probá de nuevo.");
  };

  const onRoundButton = (): void => {
    if (dictation.recording()) return dictation.stop();
    if (canSend()) return void copyRequest();
    void dictation.toggle();
  };

  // The piece Claude made for the request opens by itself.
  createEffect(
    () => pieceList(),
    (list) => {
      if (!list) return;
      const progress = newPieceForRequest(untrack(pendingRequest), list, Date.now());
      if (progress.kind === "learned") {
        writePendingRequest(progress.request);
        setPendingRequest(progress.request);
      } else if (progress.kind === "arrived") {
        forgetRequest();
        props.onOpenPiece(progress.piece);
      }
    },
  );

  // ---- another creator's captures
  async function uploadCaptures(files: Iterable<File>): Promise<void> {
    const images = [...files]
      .filter((file) => CAPTURE_TYPES.test(file.type))
      .slice(0, MAX_CAPTURES - captureIds().length);
    if (!images.length) {
      props.toaster.show("Solo capturas en JPG, PNG o WebP.");
      return;
    }
    const ids = [...captureIds()];
    setUploading(images.length);
    try {
      for (const image of images) {
        ids.push(await uploadCapture(api, image));
        setCaptureIds([...ids]);
        writeCaptures(mode, ids);
      }
      props.toaster.show("Listo: Claude las va a mirar.");
    } catch (uploadError) {
      console.error(`StudioHome:uploadCaptures failed (${images.length} capturas, modo ${mode})`, uploadError);
      props.toaster.error(`No se pudo subir la captura. ${messageForPerson(uploadError)}`);
    } finally {
      setUploading(0);
    }
  }

  return (
    <>
      <h1 class={styles.homeTitle}>{isCarousel ? "¿Qué carrusel hacemos?" : "¿Qué historias armamos?"}</h1>
      <p class={styles.homeLead}>
        Elegí de dónde sale y contale la idea a Claude. Lo que arme aparece acá para que lo revises placa por placa.
      </p>
      <div class={styles.sources} role="radiogroup" aria-label="De dónde sale">
        <For each={SOURCES[mode]}>
          {(option) => (
            <button
              type="button"
              role="radio"
              class={`${styles.source} ${source() === option.source ? styles.sourceOn : ""}`}
              aria-checked={source() === option.source ? "true" : "false"}
              onClick={() => chooseSource(option.source)}
            >
              <b class={styles.sourceTitle}>{option.title}</b>
              <span class={styles.sourceText}>{option.description}</span>
            </button>
          )}
        </For>
      </div>
      <div class={styles.sourceExtra}>
        <Switch>
          <Match when={source() === "video"}>
            <Show
              when={!videos.isError}
              fallback={<ApiErrorNotice title="No se pudieron traer tus videos." error={videos.error} />}
            >
              <select
                ref={(element) => (videoPicker = element)}
                class={styles.field}
                aria-label="El video"
                value={vid()}
                onChange={(event) => {
                  setVid(event.currentTarget.value);
                  writeVideo(event.currentTarget.value);
                }}
              >
                <Switch>
                  <Match when={videos.isPending}>
                    <option value="">Trayendo tus videos…</option>
                  </Match>
                  <Match when={!videoList().length}>
                    <option value="">Todavía no hay videos en Felia: subí uno o elegí otra opción</option>
                  </Match>
                  <Match when={true}>
                    <option value="">Elegí el video…</option>
                    <For each={videoList()}>
                      {(video) => (
                        <option value={video.vid} selected={video.vid === vid()}>
                          {video.title || video.vid}
                        </option>
                      )}
                    </For>
                  </Match>
                </Switch>
              </select>
            </Show>
          </Match>
          <Match when={source() === "inspirado"}>
            <label
              class={`${styles.drop} ${dragOver() ? styles.dropOver : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragOver(false);
                void uploadCaptures(event.dataTransfer?.files ?? []);
              }}
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                hidden
                onChange={(event) => {
                  const picked = [...(event.currentTarget.files ?? [])];
                  event.currentTarget.value = "";
                  void uploadCaptures(picked);
                }}
              />
              <b class={styles.dropTitle}>Arrastrá las capturas acá</b>
              <span>
                {uploading()
                  ? `Subiendo ${uploading()} captura${uploading() === 1 ? "" : "s"}…`
                  : `o tocá para elegirlas (hasta ${MAX_CAPTURES})`}
              </span>
            </label>
            <Show when={captureIds().length}>
              <div class={styles.captures}>
                <For each={captureIds()}>{(id) => <img src={`/raw/${id}`} alt="" />}</For>
              </div>
            </Show>
            <input
              type="text"
              class={`${styles.field} ${styles.authorField}`}
              aria-label="De quién es"
              placeholder="De quién es (opcional): @usuario"
              value={author()}
              onInput={(event) => {
                setAuthor(event.currentTarget.value);
                writeAuthor(event.currentTarget.value);
              }}
            />
          </Match>
        </Switch>
      </div>
      <p class={styles.homeNote}>
        Fondos: Claude usa cuadros de tu video o las fotos que pongas en tu carpeta Editar con IA › 1 Referencias ›
        Fondos.
      </p>

      <section class={styles.list}>
        <h2 class={styles.listTitle}>{isCarousel ? "Tus carruseles" : "Tus historias"}</h2>
        <Switch>
          <Match when={pieceList()}>
            <Show
              when={ownPieces().length}
              fallback={
                <div class={styles.empty}>
                  <b>Todavía no armaste {isCarousel ? "carruseles" : "historias"}.</b>
                  <br />
                  Elegí de dónde sale, contá la idea abajo y pegale el pedido a Claude.
                </div>
              }
            >
              <div class={styles.grid}>
                <For each={ownPieces()} keyed={(piece) => piece.id}>
                  {(piece) => <PieceCard piece={piece()} />}
                </For>
              </div>
            </Show>
          </Match>
          <Match when={pieces.isError}>
            <ApiErrorNotice title="No se pudieron traer tus piezas." error={pieces.error} />
          </Match>
          <Match when={true}>
            <p class={styles.muted}>Trayendo lo que ya armaste…</p>
          </Match>
        </Switch>
      </section>

      <div class={styles.composerZone}>
        <Show when={waiting()}>
          <div class={styles.waiting}>
            <i aria-hidden="true" />
            <span>Pegá el pedido en el chat de Claude. Lo que arme aparece acá solo.</span>
            <button type="button" class={`${styles.button} ${styles.buttonSmall}`} onClick={() => void copyAgain()}>
              Copiar de nuevo
            </button>
            <button type="button" class={styles.link} onClick={forgetRequest}>
              Cancelar
            </button>
          </div>
        </Show>
        <Show when={note()}>
          <p class={styles.composerNote}>{note()}</p>
        </Show>
        <div class={styles.composer}>
          <div class={styles.ideaField}>
            <textarea
              ref={(element) => {
                ideaBox = element;
                element.value = untrack(idea);
                queueMicrotask(fitIdeaBox);
              }}
              rows={1}
              aria-label="Tu idea"
              placeholder={placeholderFor(source(), mode)}
              onInput={(event) => {
                setIdea(event.currentTarget.value);
                writeDraft(mode, event.currentTarget.value);
                fitIdeaBox();
                setNote("");
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.isComposing || mediaMatches(TOUCH_QUERY)) return;
                event.preventDefault();
                if (!dictation.recording()) void copyRequest();
              }}
            />
          </div>
          <button
            type="button"
            class={`${styles.round} ${dictation.recording() ? styles.roundRecording : ""}`}
            aria-label={roundButtonLabel()}
            title={roundButtonLabel()}
            onClick={onRoundButton}
          >
            <Switch fallback={<MicIcon />}>
              <Match when={dictation.recording()}>
                <StopIcon />
              </Match>
              <Match when={canSend()}>
                <SendIcon />
              </Match>
            </Switch>
          </button>
        </div>
      </div>
    </>
  );
}

/** A piece in the list: its cover, title, status, version and slides. A cover that is a video plays its frame. */
function PieceCard(props: { piece: StudioPieceRow }): JSX.Element {
  const [coverIsVideo, setCoverIsVideo] = createSignal(false);
  return (
    <Link to="/studio" hash={pieceHash(props.piece.id)} class={styles.card}>
      <div class={styles.cover} style={{ "aspect-ratio": aspectRatioOf(props.piece.tipo) }}>
        <Show when={props.piece.portada}>
          {(cover) => (
            <Show
              when={!coverIsVideo()}
              fallback={<video src={`/raw/${cover()}`} muted playsinline preload="metadata" />}
            >
              <img src={`/raw/${cover()}`} alt="" loading="lazy" onError={() => setCoverIsVideo(true)} />
            </Show>
          )}
        </Show>
      </div>
      <b class={styles.cardTitle}>{props.piece.titulo || "Sin título"}</b>
      <small class={styles.cardMeta}>
        <StatusChip status={props.piece.estado} working={props.piece.trabajando} />
        <span>
          v{props.piece.version} · {props.piece.n} placa{props.piece.n === 1 ? "" : "s"}
        </span>
      </small>
    </Link>
  );
}
