/**
 * «Ver cómo queda», on the shared {@link Dialog}: the variant of a builder plays at once, without rendering, with its
 * lines on the side (tap one to play from there), the new cuts to listen to, the check, and «Renderizar con Claude».
 * Each line can carry a note for Claude, and «+» adds a new scene after it: how long it lasts (0 to 10 s), what should
 * happen, music and sound effects. Tapping the screen or Space pauses; Escape closes the note, then the preview.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { AutoGrowTextarea, Slider, Switch } from "../../../ui/fields.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { SheetSource } from "../../api/queries/scale.ts";
import { Checks, RENDER_AUTOMATIC, RENDER_BY_HAND } from "./builder.tsx";
import { pieceStyle } from "./piece-colors.ts";
import { createPreviewPlayer, type PreviewPlayer } from "./preview-player.ts";
import { EYEBROW, FROM_PILL } from "./scale-classes.ts";
import { NoteIcon, SparkIcon } from "./scale-icons.tsx";
import { useScale } from "./scale-controller.tsx";
import {
  NEW_SCENE_MAX_SECONDS,
  NOTE_LIMIT,
  clipsOf,
  closeLabelOf,
  cutsOf,
  decimalComma,
  draftDuration,
  needsManualWork,
  pieceOfItem,
  sourceById,
  verify,
  versionOf,
  whyNotRenderable,
  type DraftItem,
  type PreviewClip,
  type ScaleData,
} from "./scale-model.ts";
import { SendingOverlay } from "./sending-overlay.tsx";
import { CloseBadge } from "./video-row.tsx";

/** The marks under the new scene's duration: every second, labeled at 0, 5 and 10. */
const SECOND_MARKS = Array.from({ length: NEW_SCENE_MAX_SECONDS + 1 }, (_unused, second) => second);
const LABELED_SECONDS = [0, 5, 10];
/** How long a cut plays on each side when listening to it. */
const CUT_SIDE_S = 2.2;
/** A new scene's length when it is added. */
const NEW_SCENE_SECONDS = 3;
/** The pause button's labels. */
type PlayLabel = "❚❚ Pausa" | "▶ Seguir" | "▶ Ver de nuevo";

/** A note as it is kept: without the spaces around it, up to {@link NOTE_LIMIT}. */
const tidyNote = (text: string) => text.trim().slice(0, NOTE_LIMIT);

const CONTROL = "h-auto rounded-lg px-[11px] py-1.5 text-[13px]";
const DARK = "border-ink bg-ink text-paper hover:border-ink hover:bg-ink";

/** The slate for what cannot be seen. */
function Slate({ clip, item }: { clip: PreviewClip; item: DraftItem | undefined }) {
  const piece = clip.piece;
  const pill = "rounded-full border border-dashed border-[#fca5a5] px-2.5 py-1 text-[11px] font-medium text-[#fca5a5]";
  return (
    <div
      className={cn(
        "absolute inset-0 flex flex-col items-center justify-center gap-3 bg-stage-raised p-7 text-center text-[17px] leading-[1.4] [overflow-wrap:anywhere] text-paper",
        clip.slate === "nuevo" && "bg-white text-ink",
      )}
      data-kind={clip.slate}
    >
      {clip.slate === "nuevo" ? (
        <>
          <b className={cn(pill, "border-solid border-line-strong text-ink-soft")}>
            Escena nueva · {decimalComma(item?.d ?? piece?.d)} s · la hace Claude
          </b>
          <p className="m-0 text-[22px] leading-[1.3] font-semibold">
            {item?.texto || piece?.texto || "Escribí qué querés que pase acá"}
          </p>
          <small className="text-[13px] leading-[1.45] text-ink-mute">
            Música: {(item?.musica ?? piece?.musica) ? "sí" : "no"} · Efectos de sonido:{" "}
            {(item?.sfx ?? piece?.sfx) ? "sí" : "no"}
          </small>
        </>
      ) : null}
      {clip.slate === "sinvista" ? (
        <>
          <b className={cn(pill, "border-ink-soft text-on-stage-soft")}>Sin vista previa</b>
          <p className="m-0">{piece?.texto}</p>
          <small className="text-[13px] leading-[1.45] text-ink-faint">
            {piece?.imported
              ? `Viene de "${piece.imported.boardName}" y todavía no tiene una versión editada: Claude la corta del crudo.`
              : "Todavía no tiene una versión editada."}
          </small>
        </>
      ) : null}
      {clip.slate === "falta" ? (
        <>
          <b className={pill}>{piece?.grabada ? "Sin editar" : "Falta grabar"}</b>
          <p className="m-0">{piece?.texto}</p>
        </>
      ) : null}
    </div>
  );
}

/**
 * The preview (shown while a builder's «Ver cómo queda» is open).
 *
 * @returns the dialog.
 */
export function PreviewDialog() {
  const scale = useScale();
  const data = scale.data;
  const source = data && scale.previewSource ? sourceById(data.board, scale.previewSource) : undefined;
  /** The line whose note for Claude is open (Escape closes it before the preview). */
  const [noteIndex, setNoteIndex] = useState<number | null>(null);
  return (
    <Dialog
      open={!!source}
      onOpenChange={(open) => {
        if (open) return;
        setNoteIndex(null);
        scale.setPreviewSource(null);
      }}
      title="Vista previa de la variante"
      hideTitle
      onOpenAutoFocus={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => {
        if (noteIndex === null) return;
        event.preventDefault();
        setNoteIndex(null);
      }}
      className="w-full max-w-[calc(100%-1rem)] gap-[18px] bg-paper p-3 sm:max-w-[calc(100%-2rem)] min-[761px]:w-auto min-[761px]:grid-cols-[auto_minmax(0,360px)] min-[761px]:p-4"
    >
      {data && source ? (
        <PreviewBody data={data} source={source} noteIndex={noteIndex} setNoteIndex={setNoteIndex} />
      ) : null}
    </Dialog>
  );
}

function PreviewBody({
  data,
  source,
  noteIndex,
  setNoteIndex,
}: {
  data: ScaleData;
  source: SheetSource;
  noteIndex: number | null;
  setNoteIndex: (index: number | null) => void;
}) {
  const scale = useScale();
  const items = scale.draftOf(source.id);
  const [button, setButton] = useState<PlayLabel>("❚❚ Pausa");
  const [tapNeeded, setTapNeeded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [slate, setSlate] = useState<PreviewClip | null>(null);
  const [shownVideo, setShownVideo] = useState<number | null>(null);
  const [line, setLine] = useState<number | null>(null);
  const [flash, setFlash] = useState<{ text: string; key: number } | null>(null);
  const firstVideoRef = useRef<HTMLVideoElement | null>(null);
  const secondVideoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<PreviewPlayer | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const progressRef = useRef<HTMLElement | null>(null);
  const flashCount = useRef(0);

  const pieces = items.map((item) => pieceOfItem(data, source, item));
  const clipsFrom = (start: number) =>
    clipsOf(
      data,
      source,
      scale.currentDraftOf(source.id).slice(start),
      versionOf(data, source, scale.currentDraftOf(source.id)),
      start,
    );
  const cuts = cutsOf(data, source, items);
  const checks = verify(data, source, items);
  const whyNot = whyNotRenderable(data, source, items);
  const sending = scale.sending === source.id;
  const closePreview = () => scale.setPreviewSource(null);

  const save = (next: DraftItem[]) => {
    scale.setDraft(source.id, next);
    if (!next.length) closePreview();
  };
  const editItem = (index: number, change: Partial<DraftItem>) => {
    const next = scale
      .currentDraftOf(source.id)
      .map((item, position) => (position === index ? { ...item, ...change } : item));
    save(next);
    return next;
  };
  /** Saves or deletes (empty) a line's note for Claude. */
  const setNote = (index: number, note: string) =>
    save(
      scale.currentDraftOf(source.id).map((item, position) => {
        if (position !== index) return item;
        const { nota: _previous, ...rest } = item;
        return note ? { ...rest, nota: note } : rest;
      }),
    );
  /** A new scene being edited shows still. */
  const showStill = (index: number, item: DraftItem) => {
    const player = playerRef.current;
    player?.stop();
    if (item.nuevo)
      player?.showStill({ slate: "nuevo", start: 0, end: item.d ?? 0, parts: [{ index, start: 0, end: item.d ?? 0 }] });
    setLine(index);
  };
  const flashOnce = (text: string) => {
    flashCount.current += 1;
    setFlash({ text, key: flashCount.current });
  };
  const togglePause = () => {
    const player = playerRef.current;
    if (!player) return;
    flashOnce(player.isPlaying() ? "❚❚" : "▶");
    player.togglePause(() => player.start(clipsFrom(0)));
  };
  const jump = (index: number) => {
    const current = scale.currentDraftOf(source.id);
    const pair = [current[index], current[index + 1]].filter((item): item is DraftItem => !!item);
    const clips = clipsOf(data, source, pair, versionOf(data, source, current), index);
    const [before, after] = clips;
    if (clips.length === 2 && before && after && !before.slate && !after.slate) {
      before.start = Math.max(before.start, before.end - CUT_SIDE_S);
      after.end = Math.min(after.end, after.start + CUT_SIDE_S);
      if (before.parts[0]) before.parts[0].start = before.start;
      if (after.parts[0]) after.parts[0].end = after.end;
    }
    playerRef.current?.start(clips, () => clipsFrom(0));
  };

  /** Space pauses, except while typing or on a control. */
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === " " && !(event.target as Element).closest("input,textarea,select,button,[role=slider]")) {
      event.preventDefault();
      togglePause();
    }
  });
  const startPlaying = useEffectEvent(() => playerRef.current?.start(clipsFrom(0)));
  useEffect(() => {
    const first = firstVideoRef.current;
    const second = secondVideoRef.current;
    if (!first || !second) return;
    const player = createPreviewPlayer([first, second], {
      setButton,
      setTapNeeded,
      setLoading,
      setSlate,
      setShownVideo,
      setProgress: (lineIndex, progress) => {
        if (progressRef.current) progressRef.current.style.width = `${progress}%`;
        setLine(lineIndex);
      },
    });
    playerRef.current = player;
    startPlaying();
    const keydown = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", keydown);
    return () => {
      player.dispose();
      playerRef.current = null;
      document.removeEventListener("keydown", keydown);
    };
  }, []);
  // the note closes with the preview (it opens again without one)
  useEffect(() => () => setNoteIndex(null), [setNoteIndex]);
  // the line playing stays in view
  useEffect(() => {
    if (line !== null) listRef.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: "nearest" });
  }, [line]);

  const render = async () => {
    playerRef.current?.stop();
    if (await scale.renderDraft(source.id, scale.currentDraftOf(source.id), null)) closePreview();
  };
  const addScene = (index: number) => {
    const next = [...scale.currentDraftOf(source.id)];
    const scene: DraftItem = { nuevo: true, d: NEW_SCENE_SECONDS, texto: "", musica: false, sfx: false };
    next.splice(index + 1, 0, scene);
    save(next);
    showStill(index + 1, scene);
    setTimeout(
      () => listRef.current?.querySelector<HTMLTextAreaElement>(`[data-scene-text="${index + 1}"]`)?.focus(),
      30,
    );
  };

  return (
    <>
      <div
        className="relative mx-auto aspect-[9/16] w-[min(calc(100vw-2.5rem),46svh)] max-w-full cursor-pointer overflow-hidden rounded-xl bg-black min-[761px]:h-[min(80svh,760px)] min-[761px]:w-auto"
        onClick={(event) => {
          if ((event.target as Element).closest("[data-tap]"))
            return void playerRef.current?.togglePause(() => playerRef.current?.start(clipsFrom(0)));
          togglePause();
        }}
      >
        <video
          ref={firstVideoRef}
          playsInline
          preload="auto"
          className={cn("absolute inset-0 size-full object-cover opacity-0", shownVideo === 0 && "opacity-100")}
        />
        <video
          ref={secondVideoRef}
          playsInline
          preload="auto"
          className={cn("absolute inset-0 size-full object-cover opacity-0", shownVideo === 1 && "opacity-100")}
        />
        {slate ? <Slate clip={slate} item={items[slate.parts[0]?.index ?? -1]} /> : null}
        {tapNeeded ? (
          <div
            className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/50 text-base font-semibold text-white"
            data-tap=""
          >
            ▶ Tocá para reproducir
          </div>
        ) : null}
        {loading ? (
          <div
            className="absolute top-3 right-3 size-[18px] animate-spin rounded-full border-2 border-white/35 border-t-white motion-reduce:animate-none"
            aria-label="Cargando"
          />
        ) : null}
        {flash ? (
          <div
            key={flash.key}
            className="pointer-events-none absolute top-1/2 left-1/2 -mt-[42px] -ml-[42px] flex size-[84px] animate-flash items-center justify-center rounded-full bg-ink/58 text-[30px] text-white opacity-0 motion-reduce:hidden"
            aria-hidden="true"
          >
            {flash.text}
          </div>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col min-[761px]:max-h-[min(80svh,760px)] min-[761px]:min-h-0">
        <div className="flex items-center pr-8">
          <p className={EYEBROW}>Vista previa · sin renderizar</p>
        </div>
        <h3 className="m-0 mt-1 flex flex-wrap items-center gap-1.5 font-serif text-[28px] leading-[1.1]">
          {items.length} pieza{items.length > 1 ? "s" : ""} · ≈ {Math.round(draftDuration(data, source, items))} s{" "}
          <span className="font-sans">
            <CloseBadge label={closeLabelOf(pieces)} />
          </span>
        </h3>
        <div className="mt-2.5 h-1 overflow-hidden rounded-[2px] bg-line" aria-hidden="true">
          <i ref={progressRef} className="block h-full w-0 bg-ink" />
        </div>
        <div className="mt-2.5 flex flex-wrap gap-[7px]">
          <Button variant="outline" size="sm" className={cn(CONTROL, DARK)} onClick={togglePause}>
            {button}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={CONTROL}
            onClick={() => playerRef.current?.start(clipsFrom(0))}
          >
            ↺ Desde el principio
          </Button>
        </div>
        <div
          className="mt-3 flex flex-col gap-3 pr-1 min-[761px]:min-h-0 min-[761px]:overflow-auto"
          onScroll={() => setNoteIndex(null)}
        >
          <ol ref={listRef} className="m-0 flex list-none flex-col gap-1.5 p-0">
            {items.map((item, index) => (
              <li key={`${index}-${item.nuevo ? "nuevo" : item.id}`} className="group/row relative">
                {item.nuevo ? (
                  <NewScene
                    item={item}
                    index={index}
                    current={line === index}
                    onFocus={() => showStill(index, item)}
                    onChange={(change) => {
                      const next = editItem(index, change);
                      const edited = next[index];
                      if (edited && !playerRef.current?.isPlaying()) showStill(index, edited);
                    }}
                    onRemove={() => {
                      playerRef.current?.stop();
                      save(scale.currentDraftOf(source.id).filter((_item, position) => position !== index));
                    }}
                  />
                ) : (
                  <PartLine
                    data={data}
                    source={source}
                    item={item}
                    index={index}
                    current={line === index}
                    noteOpen={noteIndex === index}
                    onPlay={() => playerRef.current?.start(clipsFrom(index))}
                    onNote={() => setNoteIndex(noteIndex === index ? null : index)}
                    onSaveNote={(note) => {
                      setNote(index, note);
                      setNoteIndex(null);
                    }}
                    onCancelNote={() => setNoteIndex(null)}
                  />
                )}
                <button
                  type="button"
                  className="absolute right-0 -bottom-[9px] left-0 z-(--layer-page-raised) flex h-4 w-full cursor-pointer items-center justify-center border-0 bg-transparent p-0 opacity-0 group-hover/row:opacity-100 before:absolute before:top-[7px] before:right-1 before:left-1 before:h-0.5 before:rounded-[2px] before:bg-ink before:opacity-85 before:content-[''] focus-visible:opacity-100 [@media(hover:none)]:relative [@media(hover:none)]:bottom-auto [@media(hover:none)]:mt-1 [@media(hover:none)]:h-[22px] [@media(hover:none)]:opacity-100 [@media(hover:none)]:before:opacity-15"
                  aria-label="Sumar una escena nueva después de esta parte"
                  title="Sumar una escena nueva después de esta parte"
                  onClick={() => addScene(index)}
                >
                  <i className="relative size-[18px] rounded-full bg-ink text-center text-sm leading-[18px] font-semibold text-white not-italic shadow-[0_0_0_3px_var(--paper)] [@media(hover:none)]:bg-[#bfbecf]">
                    +
                  </i>
                  <span className="absolute -top-px right-2 rounded-[4px] bg-paper px-[5px] text-[10px] font-medium text-ink [@media(hover:none)]:text-ink-faint">
                    escena nueva
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {cuts.length ? (
            <div className="flex flex-wrap gap-1.5">
              <p className={cn(EYEBROW, "w-full")}>Cortes nuevos · escuchá si quedan naturales</p>
              {cuts.map((cut) => (
                <Button variant="outline" key={cut} size="sm" className={CONTROL} onClick={() => jump(cut)}>
                  ▶ {items[cut]?.nuevo ? "escena nueva" : items[cut]?.id} →{" "}
                  {items[cut + 1]?.nuevo ? "escena nueva" : items[cut + 1]?.id}
                </Button>
              ))}
            </div>
          ) : null}
          <Checks checks={checks} />
        </div>
        <div className="mt-auto flex justify-end pt-3.5">
          <Tooltip
            label={whyNot || (needsManualWork(items, scale.projectId ?? "") ? RENDER_BY_HAND : RENDER_AUTOMATIC)}
          >
            <span className="inline-flex" tabIndex={whyNot ? 0 : undefined}>
              <Button variant="default" disabled={!!whyNot || sending} onClick={() => void render()}>
                <SparkIcon />
                Renderizar con Claude
              </Button>
            </span>
          </Tooltip>
        </div>
      </div>
      {sending ? <SendingOverlay text="Mandando a Claude…" withBar={false} className="rounded-2xl" /> : null}
    </>
  );
}

/** A line of the variant: tap it to play from there; its note for Claude opens under it. */
function PartLine({
  data,
  source,
  item,
  index,
  current,
  noteOpen,
  onPlay,
  onNote,
  onSaveNote,
  onCancelNote,
}: {
  data: ScaleData;
  source: SheetSource;
  item: DraftItem;
  index: number;
  current: boolean;
  noteOpen: boolean;
  onPlay: () => void;
  onNote: () => void;
  onSaveNote: (note: string) => void;
  onCancelNote: () => void;
}) {
  const piece = pieceOfItem(data, source, item);
  return (
    <>
      <div
        className={cn(
          "flex items-start gap-1 rounded-md border-l-3 border-transparent transition-[box-shadow,transform] duration-100",
          piece?.falta && "border border-dashed border-l-3 border-record bg-white text-status-rejected-foreground",
          current && "translate-x-[3px] shadow-[0_0_0_2px_var(--ink)] motion-reduce:translate-x-0",
        )}
        style={piece && !piece.falta ? pieceStyle(piece.tipo) : undefined}
        data-line={index}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-[7px] border-0 bg-transparent px-[7px] py-1.5 text-left text-xs leading-[1.35] [overflow-wrap:anywhere] text-inherit"
          onClick={onPlay}
          title="Reproducir desde acá"
        >
          <b className="min-w-[30px] flex-none text-[11px] font-medium">{piece?.id ?? item.id}</b>
          <span>
            {piece?.falta && !piece.imported ? (piece.grabada ? "Sin editar · " : "Falta · ") : ""}
            {piece?.texto}
            {piece?.imported ? <span className={cn(FROM_PILL, "ml-1.5")}>↗ {piece.imported.boardName}</span> : null}
          </span>
        </button>
        <Tooltip label={item.nota ? "Ver o cambiar la nota para Claude" : "Dejarle una nota a Claude sobre esta parte"}>
          <button
            type="button"
            className={cn(
              "mt-[3px] mr-1 flex size-[26px] flex-none cursor-pointer items-center justify-center rounded-[7px] border-0 bg-white/88 text-ink-soft shadow-[0_0_0_1px_rgba(18,18,21,0.1)] hover:text-ink hover:shadow-[0_0_0_1px_var(--ink)]",
              item.nota && "bg-[#fef3c7] text-[#b45309] shadow-[0_0_0_1px_#fcd34d]",
            )}
            aria-label="Nota para Claude"
            aria-expanded={noteOpen}
            onClick={onNote}
          >
            <NoteIcon />
          </button>
        </Tooltip>
      </div>
      {item.nota && !noteOpen ? (
        <button
          type="button"
          className="mt-1 ml-[41px] flex w-[calc(100%-41px)] cursor-pointer items-start gap-1.5 border-0 border-l-2 border-[#fde68a] bg-transparent py-1 pl-[9px] text-left text-[12.5px] leading-[1.4] [overflow-wrap:anywhere] text-[#713f12] [&_svg]:mt-0.5 [&_svg]:flex-none [&_svg]:text-[#b45309]"
          title="Cambiar la nota"
          onClick={onNote}
        >
          <NoteIcon />
          <span>{item.nota}</span>
        </button>
      ) : null}
      {noteOpen ? (
        <NoteEditor
          pieceId={piece?.id ?? item.id}
          saved={item.nota ?? ""}
          onSave={onSaveNote}
          onCancel={onCancelNote}
        />
      ) : null}
    </>
  );
}

/** The note for Claude of a line, being written: Ctrl/⌘+Enter or «Guardar» keeps it, «Borrar nota» deletes it. */
function NoteEditor({
  pieceId,
  saved,
  onSave,
  onCancel,
}: {
  pieceId: string | undefined;
  saved: string;
  onSave: (note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState(saved);
  return (
    <div className="mt-1.5 mb-1 ml-2.5 border-l-2 border-[#fcd34d] py-2 pl-3">
      <p className={EYEBROW}>Nota para Claude · {pieceId}</p>
      <AutoGrowTextarea
        autoFocus
        maxLength={NOTE_LIMIT}
        aria-label={`Nota para Claude sobre ${pieceId ?? "esta parte"}`}
        placeholder="Qué querés que Claude haga en esta parte. Ej.: poné un mate blanco con las letras animadas, porque acá aparezco con otra ropa"
        className="mt-1.5 min-h-[84px] w-full bg-[#fffdf2] text-base sm:text-sm"
        value={note}
        onFocus={(event) => {
          const end = event.currentTarget.value.length;
          event.currentTarget.setSelectionRange(end, end);
        }}
        onChange={(event) => setNote(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSave(tidyNote(note));
          }
        }}
      />
      <div className="mt-2 flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          className="rounded-[7px] text-ink-mute hover:bg-[#fff1f2] hover:text-[#9f1239]"
          onClick={() => (saved ? onSave("") : onCancel())}
        >
          {saved ? "Borrar nota" : "Cancelar"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={cn("rounded-lg font-semibold", DARK)}
          onClick={() => onSave(tidyNote(note))}
        >
          Guardar
        </Button>
      </div>
    </div>
  );
}

/** A new scene: how long it lasts, what should happen, music and sound effects. */
function NewScene({
  item,
  index,
  current,
  onFocus,
  onChange,
  onRemove,
}: {
  item: DraftItem;
  index: number;
  current: boolean;
  onFocus: () => void;
  onChange: (change: Partial<DraftItem>) => void;
  onRemove: () => void;
}) {
  const seconds = item.d ?? 0;
  return (
    <div
      className={cn(
        "rounded-[10px] border border-l-3 border-line-strong border-l-ink bg-white px-[11px] pt-2.5 pb-[11px] transition-[box-shadow,transform] duration-100",
        current && "translate-x-[3px] shadow-[0_0_0_2px_var(--ink)] motion-reduce:translate-x-0",
      )}
      data-line={index}
      onFocus={onFocus}
    >
      <div className="flex items-center gap-2">
        <b className="text-xs font-semibold whitespace-nowrap">✦ Escena nueva</b>
        <small className="text-[11.5px] text-ink-mute">no está en el crudo: la hace Claude</small>
        <button
          type="button"
          className="ml-auto cursor-pointer rounded-[5px] border-0 bg-transparent px-[5px] text-base text-ink-mute hover:bg-chip hover:text-ink"
          title="Sacar la escena"
          aria-label="Sacar la escena nueva"
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      <div className="mt-2.5 flex items-center gap-3">
        <div className="relative min-w-0 flex-1 pb-[15px]">
          <Slider
            min={0}
            max={NEW_SCENE_MAX_SECONDS}
            step={0.1}
            value={seconds}
            aria-label="Cuánto dura la escena, en segundos"
            className="py-2.5 [&_[data-slot=slider-range]]:bg-ink [&_[data-slot=slider-thumb]]:border-ink"
            onValueChange={(value) => onChange({ d: Math.round(value * 10) / 10 })}
          />
          <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-[13px]" aria-hidden="true">
            {SECOND_MARKS.map((second) => (
              <i
                key={second}
                className={cn("absolute top-0 h-1 w-px bg-[#bfbecf]", second % 5 ? "" : "h-1.5 bg-ink-faint")}
                style={{ left: `${second * 10}%` }}
              />
            ))}
            {LABELED_SECONDS.map((second) => (
              <span
                key={second}
                className="absolute top-[5px] -translate-x-1/2 text-[9.5px] font-medium whitespace-nowrap text-ink-faint"
                style={{ left: `${second * 10}%` }}
              >
                {second} s
              </span>
            ))}
          </div>
        </div>
        <output className="min-w-[58px] flex-none text-right text-xl font-medium tracking-[-0.02em]">
          {decimalComma(seconds)}
          <small className="ml-0.5 text-xs text-ink-mute">s</small>
        </output>
      </div>
      <AutoGrowTextarea
        data-scene-text={index}
        rows={2}
        maxLength={NOTE_LIMIT}
        aria-label="Qué querés que pase en la escena nueva"
        placeholder="Qué querés que pase acá. Ej.: pantalla de 3 s con texto animado: comentá la palabra Claude"
        className="mt-2 min-h-[58px] w-full bg-[#f4f4f9] text-base focus-visible:bg-white sm:text-sm"
        value={item.texto ?? ""}
        onChange={(event) => onChange({ texto: event.currentTarget.value.slice(0, NOTE_LIMIT) })}
      />
      <div className="mt-2.5 flex flex-wrap gap-x-[22px] gap-y-2">
        <Switch
          checked={!!item.musica}
          onCheckedChange={(checked) => onChange({ musica: checked })}
          label="Música"
          className="items-center text-[13.5px] select-none [&>span:first-child]:mt-0"
        />
        <Switch
          checked={!!item.sfx}
          onCheckedChange={(checked) => onChange({ sfx: checked })}
          label="Efectos de sonido"
          className="items-center text-[13.5px] select-none [&>span:first-child]:mt-0"
        />
      </div>
    </div>
  );
}
