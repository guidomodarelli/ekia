/**
 * The Studio's home for one tab (stories or carousels): where the piece comes from (one of your videos, a topic, or
 * another creator's captures), the idea in the box at the bottom (written or dictated), which goes to Claude's
 * queue, and the pieces you already have. The piece Claude makes for it opens by itself.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUp, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { ChoiceGroup } from "../../../ui/choice-group.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { AutoGrowTextarea, SelectField, TextInput, type SelectOption } from "../../../ui/fields.tsx";
import { FileDropZone } from "../../../ui/file-drop-zone.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery, type LibraryVideo } from "../../api/queries/library.ts";
import { STUDIO_KEYS, studioPiecesQuery, uploadCapture } from "../../api/queries/studio.ts";
import { ApiErrorNotice, messageForPerson } from "../../components/api-error-notice.tsx";
import { useDictation } from "../../lib/use-dictation.ts";
import { useClaudeRequest } from "../production/use-claude-request.tsx";
import { TOUCH_QUERY, mediaMatches } from "../video/model/media-query.ts";
import {
  PIECE_RESOURCE,
  SOURCES,
  STUDIO_JOB,
  aspectRatioOf,
  buildRequest,
  pieceHash,
  type StudioMode,
  type StudioPieceRow,
  type StudioSource,
} from "./studio-model.ts";
import {
  readAuthor,
  readCaptures,
  readDraft,
  readSource,
  readVideo,
  writeAuthor,
  writeCaptures,
  writeDraft,
  writeSource,
  writeVideo,
} from "./studio-storage.ts";
import { StatusChip } from "./studio-ui.tsx";

/** Up to this many captures of another creator. */
const MAX_CAPTURES = 10;
const CAPTURE_TYPES = /^image\/(jpeg|png|webp)$/;
const CAPTURE_ACCEPT = "image/jpeg,image/png,image/webp";
const DICTATION_TOAST_MS = 6000;

/** The box's hint while dictating and after. */
const DICTATION_NOTES = {
  listening: "Te escucho…",
  transcribing: "Pasando a texto…",
  review: "Revisá la idea y mandala.",
} as const;

function placeholderFor(source: StudioSource, mode: StudioMode): string {
  if (source === "video") return "Qué tomar del video (opcional)…";
  if (source === "inspirado") return "De qué va el tuyo…";
  return mode === "carrusel" ? "Qué querés enseñar…" : "De qué querés hablar…";
}

/** The video picker's options: a line while they arrive, another when there are none. */
function videoOptions(videos: readonly LibraryVideo[] | undefined, isPending: boolean): SelectOption[] {
  if (isPending) return [{ value: "", label: "Trayendo tus videos…" }];
  if (!videos?.length) return [{ value: "", label: "Todavía no hay videos en Reloop: subí uno o elegí otra opción" }];
  return [
    { value: "", label: "Elegí el video…" },
    ...videos.map((video) => ({ value: video.vid, label: video.title || video.vid })),
  ];
}

/** The home's title: the same size as Guiones'. */
const HOME_TITLE = "display-title text-[40px] leading-none sm:text-5xl";

/**
 * The home of one tab. The page mounts one per tab (`key`), so `mode` does not change while it lives.
 *
 * @param props the tab and how to open a piece.
 * @returns the home.
 */
export function StudioHome({ mode, onOpenPiece }: { mode: StudioMode; onOpenPiece: (id: string) => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const isCarousel = mode === "carrusel";
  // A failed refetch keeps the last list (TanStack keeps `data`; the next one, 5 s later, tries again).
  const pieces = useQuery(studioPiecesQuery(api));
  const videos = useQuery(videosQuery(api));
  const pieceList = pieces.data ?? null;
  const videoList = videos.data ?? [];
  /** This tab's pieces, the newest first (Reloop lists them oldest first). */
  // oxlint-disable-next-line unicorn/no-array-reverse -- reverses the filter's own copy; toReversed needs the ES2023 lib (tsconfig: ES2022)
  const ownPieces = (pieceList ?? []).filter((piece) => piece.tipo === mode).reverse();

  const [source, setSource] = useState<StudioSource>(() => readSource(mode));
  const [vid, setVid] = useState(readVideo);
  const [captureIds, setCaptureIds] = useState<string[]>(() => readCaptures(mode));
  const [uploading, setUploading] = useState(0);
  const [author, setAuthor] = useState(readAuthor);
  const [idea, setIdea] = useState(() => readDraft(mode));
  const [note, setNote] = useState("");
  const ideaBoxRef = useRef<HTMLTextAreaElement | null>(null);

  const writeIdea = (text: string): void => {
    setIdea(text);
    writeDraft(mode, text);
  };

  const dictation = useDictation({
    target: () => ({ read: () => idea, write: writeIdea, focus: () => ideaBoxRef.current?.focus() }),
    onStart: () => setNote(DICTATION_NOTES.listening),
    transcribe: async (audio) =>
      (await api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).text ?? "",
    notify: (text) => notify.info(text, DICTATION_TOAST_MS),
  });
  // The note under the box follows the dictation: «Pasando a texto…», then «Revisá la idea…» once it wrote.
  const previousHintRef = useRef(dictation.hint);
  useEffect(() => {
    const previous = previousHintRef.current;
    previousHintRef.current = dictation.hint;
    if (dictation.hint === "transcribing") setNote(DICTATION_NOTES.transcribing);
    else if (dictation.hint === null && previous) setNote(idea.trim() ? DICTATION_NOTES.review : "");
  }, [dictation.hint, idea]);

  /** What the box can do now: send the request, or dictate the idea. */
  const canSend = !!idea.trim() || (source === "video" && !!vid);
  const roundButtonLabel = dictation.recording ? "Terminar" : canSend ? "Pedírselo a Claude" : "Dictar tu idea";

  const chooseSource = (next: StudioSource): void => {
    setSource(next);
    writeSource(mode, next);
    ideaBoxRef.current?.focus();
  };

  /** The piece Claude made opens by itself. */
  const claude = useClaudeRequest({
    kind: STUDIO_JOB[mode],
    // redoing a piece is followed in that piece
    isOwn: (resources) => !resources.some((resource) => resource.startsWith(PIECE_RESOURCE)),
    onSaved: () => void queryClient.invalidateQueries({ queryKey: STUDIO_KEYS.pieces }),
    onDone: (job) => {
      const made = job.outputs.filter((output) => output.startsWith(PIECE_RESOURCE)).at(-1);
      if (made) onOpenPiece(made.slice(PIECE_RESOURCE.length));
    },
  });
  async function askClaude(): Promise<void> {
    const result = buildRequest({
      mode,
      source,
      idea,
      video: videoList.find((video) => video.vid === vid) ?? null,
      captureIds,
      author,
    });
    if (!result.ok) {
      if (result.focusIdea) ideaBoxRef.current?.focus();
      notify.info(result.problem);
      return;
    }
    if (!(await claude.send(result.text, result.resources))) return;
    setNote("");
    // what was written while it was being sent stays
    if (readDraft(mode) === idea) writeIdea("");
    if (source === "inspirado") {
      setCaptureIds([]);
      writeCaptures(mode, []);
    }
  }

  const onRoundButton = (): void => {
    if (dictation.recording) return dictation.stop();
    if (canSend) return void askClaude();
    void dictation.toggle();
  };
  const onIdeaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || mediaMatches(TOUCH_QUERY)) return;
    event.preventDefault();
    if (!dictation.recording && !claude.sending) void askClaude();
  };

  // ---- another creator's captures
  async function uploadCaptures(files: readonly File[]): Promise<void> {
    const images = files.filter((file) => CAPTURE_TYPES.test(file.type)).slice(0, MAX_CAPTURES - captureIds.length);
    if (!images.length) {
      notify.info("Solo capturas en JPG, PNG o WebP.");
      return;
    }
    const ids = [...captureIds];
    setUploading(images.length);
    try {
      for (const image of images) {
        ids.push(await uploadCapture(api, image));
        setCaptureIds([...ids]);
        writeCaptures(mode, ids);
      }
      notify.info("Listo: Claude las va a mirar.");
    } catch (uploadError) {
      console.error(`StudioHome:uploadCaptures failed (${images.length} capturas, modo ${mode})`, uploadError);
      notify.error(`No se pudo subir la captura. ${messageForPerson(uploadError)}`);
    }
    setUploading(0); // after the try: React Compiler does not take `finally` yet, and the catch does not rethrow
  }

  return (
    <>
      <h1 className={cn(HOME_TITLE, "m-0 [overflow-wrap:anywhere]")}>
        {isCarousel ? "¿Qué carrusel hacemos?" : "¿Qué historia diseñamos?"}
      </h1>
      <ChoiceGroup
        className="mt-5 sm:mt-[26px]"
        label="De dónde sale"
        value={source}
        onValueChange={chooseSource}
        options={SOURCES[mode].map((option) => ({
          value: option.source,
          title: option.title,
          description: option.description,
        }))}
      />
      <div className="mt-3.5">
        {source === "video" ? (
          videos.isError ? (
            <ApiErrorNotice title="No se pudieron traer tus videos." error={videos.error} />
          ) : (
            <SelectField
              aria-label="El video"
              className="w-full"
              value={videos.isPending || !videoList.length ? "" : vid}
              options={videoOptions(videos.data, videos.isPending)}
              onValueChange={(next) => {
                setVid(next);
                writeVideo(next);
              }}
            />
          )
        ) : null}
        {source === "inspirado" ? (
          <>
            <FileDropZone
              accept={CAPTURE_ACCEPT}
              multiple
              onFiles={(files) => void uploadCaptures(files)}
              title="Arrastrá las capturas acá"
              hint={
                uploading
                  ? `Subiendo ${uploading} captura${uploading === 1 ? "" : "s"}…`
                  : `o tocá para elegirlas (hasta ${MAX_CAPTURES})`
              }
            />
            {captureIds.length ? (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {captureIds.map((id) => (
                  <img
                    key={id}
                    src={`/raw/${id}`}
                    alt=""
                    className="h-20 w-16 rounded-lg border border-border object-cover"
                  />
                ))}
              </div>
            ) : null}
            <TextInput
              className="mt-2.5"
              aria-label="De quién es"
              placeholder="De quién es (opcional): @usuario"
              value={author}
              onChange={(event) => {
                setAuthor(event.currentTarget.value);
                writeAuthor(event.currentTarget.value);
              }}
            />
          </>
        ) : null}
      </div>
      <p className="mx-0.5 mt-3.5 text-[13px] leading-normal text-muted-foreground">
        Fondos: Claude usa cuadros de tu video o las fotos que pongas en tu carpeta Editar con IA › 1 References ›
        Fondos.
      </p>

      {claude.status}
      <section className="mt-10 mb-7">
        <h2 className="mb-3.5 display-title text-[30px] leading-none">
          {isCarousel ? "Tus carruseles" : "Tus placas"}
        </h2>
        {pieceList ? (
          ownPieces.length ? (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
              {ownPieces.map((piece) => (
                <PieceTile key={piece.id} piece={piece} />
              ))}
            </div>
          ) : (
            <EmptyState
              className="py-7"
              title={isCarousel ? "Todavía no armaste carruseles." : "Todavía no diseñaste placas para historias."}
            />
          )
        ) : pieces.isError ? (
          <ApiErrorNotice title="No se pudieron traer tus piezas." error={pieces.error} />
        ) : (
          <p className="text-muted-foreground">Trayendo lo que ya armaste…</p>
        )}
      </section>

      {/* the box at the bottom, as in Guiones (like WhatsApp's) */}
      <div className="sticky bottom-0 z-(--layer-page-floating) mt-auto bg-[linear-gradient(transparent,var(--background)_28px)] pt-7 pb-[calc(16px+env(safe-area-inset-bottom))]">
        {note ? <p className="mb-3 ml-1.5 text-[13.5px] leading-[1.45] text-muted-foreground">{note}</p> : null}
        <div className="flex items-end gap-2">
          <AutoGrowTextarea
            ref={ideaBoxRef}
            rows={1}
            aria-label="Tu idea"
            placeholder={placeholderFor(source, mode)}
            className="max-h-[38svh] flex-1"
            value={idea}
            onChange={(event) => {
              writeIdea(event.currentTarget.value);
              setNote("");
            }}
            onKeyDown={onIdeaKeyDown}
          />
          <Tooltip label={roundButtonLabel}>
            <Button
              variant={dictation.recording ? "destructive" : "default"}
              size="icon-lg"
              aria-label={roundButtonLabel}
              className="shrink-0"
              disabled={claude.sending}
              onClick={onRoundButton}
            >
              {dictation.recording ? (
                <Square aria-hidden="true" fill="currentColor" />
              ) : canSend ? (
                <ArrowUp aria-hidden="true" strokeWidth={2.4} />
              ) : (
                <Mic aria-hidden="true" />
              )}
            </Button>
          </Tooltip>
        </div>
      </div>
    </>
  );
}

/** A piece in the list: its cover, title, status, version and slides. A cover that is a video plays its frame. */
function PieceTile({ piece }: { piece: StudioPieceRow }) {
  const [coverIsVideo, setCoverIsVideo] = useState(false);
  const cover = piece.portada;
  return (
    <Link to="/studio" hash={pieceHash(piece.id)} className="block min-w-0 text-inherit no-underline">
      <div
        className="relative overflow-hidden rounded-xl border border-border bg-muted"
        style={{ aspectRatio: aspectRatioOf(piece.tipo) }}
      >
        {cover ? (
          coverIsVideo ? (
            <video
              src={`/raw/${cover}`}
              muted
              playsInline
              preload="metadata"
              className="block size-full object-cover"
            />
          ) : (
            <img
              src={`/raw/${cover}`}
              alt=""
              loading="lazy"
              className="block size-full object-cover"
              onError={() => setCoverIsVideo(true)}
            />
          )
        ) : null}
      </div>
      <b className="mx-0.5 mt-2 mb-[3px] block text-sm leading-[1.3] font-semibold [overflow-wrap:anywhere]">
        {piece.titulo || "Sin título"}
      </b>
      <small className="mx-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium tracking-[0.04em] text-muted-foreground">
        <StatusChip status={piece.estado} working={piece.trabajando} />
        <span>
          v{piece.version} · {piece.n} placa{piece.n === 1 ? "" : "s"}
        </span>
      </small>
    </Link>
  );
}
