/**
 * «Ver cómo queda»: the variant of a builder plays at once, without rendering, with its lines on the side (tap one to
 * play from there), the new cuts to listen to, the check, and «Renderizar con Claude». Each line can carry a note for
 * Claude, and «+» adds a new scene after it: how long it lasts (0 to 10 s), what should happen, music and sound
 * effects. Tapping the screen or Space pauses; Escape closes.
 */
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Checks } from "./builder.tsx";
import gold from "./gold-button.module.css";
import { pieceStyle } from "./piece-colors.ts";
import { createPreviewPlayer, type PreviewPlayer } from "./preview-player.ts";
import { Mascot, NoteIcon, SparkIcon } from "./scale-icons.tsx";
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
} from "./scale-model.ts";
import { CloseBadge } from "./video-row.tsx";
import styles from "./preview-dialog.module.css";
import toggle from "./switch.module.css";

/** The marks under the new scene's duration: every second, labeled at 0, 5 and 10. */
const SECOND_MARKS = Array.from({ length: NEW_SCENE_MAX_SECONDS + 1 }, (_unused, second) => second);

/** The slate for what cannot be seen. */
function Slate(props: { clip: PreviewClip; item: DraftItem | undefined }): JSX.Element {
  const piece = () => props.clip.piece;
  return (
    <div class={styles.slate} data-kind={props.clip.slate}>
      <Show when={props.clip.slate === "nuevo"}>
        <b>Escena nueva · {decimalComma(props.item?.d ?? piece()?.d)} s · la hace Claude</b>
        <p>{props.item?.texto || piece()?.texto || "Escribí qué querés que pase acá"}</p>
        <small>
          Música: {(props.item?.musica ?? piece()?.musica) ? "sí" : "no"} · Efectos de sonido:{" "}
          {(props.item?.sfx ?? piece()?.sfx) ? "sí" : "no"}
        </small>
      </Show>
      <Show when={props.clip.slate === "sinvista"}>
        <b>Sin vista previa</b>
        <p>{piece()?.texto}</p>
        <small>
          {piece()?.imported
            ? `Viene de "${piece()?.imported?.boardName}" y todavía no tiene una versión editada: Claude la corta del crudo.`
            : "Todavía no tiene una versión editada."}
        </small>
      </Show>
      <Show when={props.clip.slate === "falta"}>
        <b>{piece()?.grabada ? "Sin editar" : "Falta grabar"}</b>
        <p>{piece()?.texto}</p>
      </Show>
    </div>
  );
}

/**
 * The preview (shown while a builder's «Ver cómo queda» is open).
 *
 * @returns the dialog.
 */
export function PreviewDialog(): JSX.Element {
  const scale = useScale();
  return (
    <Show
      when={scale.previewSource() && scale.data() ? sourceById(scale.data()!.board, scale.previewSource() ?? "") : null}
    >
      {(source) => <PreviewBody sourceId={source().id} />}
    </Show>
  );
}

function PreviewBody(props: { sourceId: string }): JSX.Element {
  const scale = useScale();
  const source = () => sourceById(scale.data()!.board, props.sourceId)!;
  const items = createMemo(() => scale.draftOf(props.sourceId));
  const [button, setButton] = createSignal<"❚❚ Pausa" | "▶ Seguir" | "▶ Ver de nuevo">("❚❚ Pausa");
  const [tapNeeded, setTapNeeded] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [slate, setSlate] = createSignal<PreviewClip | null>(null);
  const [shownVideo, setShownVideo] = createSignal<number | null>(null);
  const [line, setLine] = createSignal<number | null>(null);
  const [percent, setPercent] = createSignal(0);
  const [flash, setFlash] = createSignal<{ text: string; key: number } | null>(null);
  const [noteIndex, setNoteIndex] = createSignal<number | null>(null);
  const videos: HTMLVideoElement[] = [];
  let player: PreviewPlayer | null = null;
  let listElement: HTMLElement | undefined;

  const pieces = createMemo(() => items().map((item) => pieceOfItem(scale.data()!, source(), item)));
  const clipsFrom = (start: number) => {
    const current = scale.data();
    if (!current) return [];
    return clipsOf(current, source(), items().slice(start), versionOf(current, source(), items()), start);
  };
  const cuts = createMemo(() => cutsOf(scale.data()!, source(), items()));
  const checks = createMemo(() => verify(scale.data()!, source(), items()));
  const whyNot = createMemo(() => whyNotRenderable(scale.data()!, source(), items()));
  const sending = () => scale.sending() === props.sourceId;
  const closePreview = () => scale.setPreviewSource(null);

  const save = (next: DraftItem[]) => {
    if (!next.length) {
      scale.setDraft(props.sourceId, next);
      return closePreview();
    }
    scale.setDraft(props.sourceId, next);
  };
  const editItem = (index: number, change: Partial<DraftItem>) => {
    const next = items().map((item, position) => (position === index ? { ...item, ...change } : item));
    save(next);
    return next;
  };
  /** Saves or deletes (empty) a line's note for Claude. */
  const setNote = (index: number, note: string) =>
    save(
      items().map((item, position) => {
        if (position !== index) return item;
        const { nota: _previous, ...rest } = item;
        return note ? { ...rest, nota: note } : rest;
      }),
    );
  /** A new scene being edited shows still. */
  const showStill = (index: number, item: DraftItem) => {
    player?.stop();
    if (item.nuevo)
      player?.showStill({ slate: "nuevo", start: 0, end: item.d ?? 0, parts: [{ index, start: 0, end: item.d ?? 0 }] });
    setLine(index);
  };
  const flashOnce = (text: string) => setFlash({ text, key: Date.now() });
  const togglePause = () => {
    if (!player) return;
    flashOnce(player.isPlaying() ? "❚❚" : "▶");
    player.togglePause(() => player?.start(clipsFrom(0)));
  };
  const jump = (index: number) => {
    const current = scale.data();
    const pair = [items()[index], items()[index + 1]].filter((item): item is DraftItem => !!item);
    if (!current) return;
    const clips = clipsOf(current, source(), pair, versionOf(current, source(), items()), index);
    const [before, after] = clips;
    if (clips.length === 2 && before && after && !before.slate && !after.slate) {
      before.start = Math.max(before.start, before.end - 2.2);
      after.end = Math.min(after.end, after.start + 2.2);
      if (before.parts[0]) before.parts[0].start = before.start;
      if (after.parts[0]) after.parts[0].end = after.end;
    }
    player?.start(clips, () => clipsFrom(0));
  };

  /** Escape closes the note (or the preview); Space pauses, except while typing. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (noteIndex() !== null) setNoteIndex(null);
      else closePreview();
    } else if (event.key === " " && !(event.target as Element).closest("input,textarea,select,button")) {
      event.preventDefault();
      togglePause();
    }
  };
  onSettled(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    player = createPreviewPlayer([videos[0] as HTMLVideoElement, videos[1] as HTMLVideoElement], {
      setButton,
      setTapNeeded,
      setLoading,
      setSlate,
      setShownVideo,
      setProgress: (lineIndex, progress) => {
        setPercent(progress);
        if (lineIndex !== line()) {
          setLine(lineIndex);
          listElement?.querySelector(`[data-line="${lineIndex}"]`)?.scrollIntoView({ block: "nearest" });
        }
      },
    });
    player.start(clipsFrom(0));
    document.addEventListener("keydown", onKey);
    return () => {
      player?.dispose();
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  });

  const render = async () => {
    player?.stop();
    if (await scale.renderDraft(props.sourceId, items(), null)) closePreview();
  };

  return (
    <div
      class={styles.backdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) closePreview();
      }}
    >
      <div class={styles.dialog} role="dialog" aria-modal="true" aria-label="Vista previa de la variante">
        <div
          class={styles.screen}
          onClick={(event) => {
            if ((event.target as Element).closest("[data-tap]"))
              return void player?.togglePause(() => player?.start(clipsFrom(0)));
            togglePause();
          }}
        >
          <video
            ref={(element) => (videos[0] = element)}
            playsinline
            preload="auto"
            data-on={shownVideo() === 0 ? "" : undefined}
          />
          <video
            ref={(element) => (videos[1] = element)}
            playsinline
            preload="auto"
            data-on={shownVideo() === 1 ? "" : undefined}
          />
          <Show when={slate()}>{(clip) => <Slate clip={clip()} item={items()[clip().parts[0]?.index ?? -1]} />}</Show>
          <Show when={tapNeeded()}>
            <div class={styles.tap} data-tap="">
              ▶ Tocá para reproducir
            </div>
          </Show>
          <Show when={loading()}>
            <div class={styles.spinner} aria-label="Cargando" />
          </Show>
          <Show when={flash()} keyed>
            {(shown) => (
              <div class={styles.flash} aria-hidden="true">
                {shown.text}
              </div>
            )}
          </Show>
        </div>
        <div class={styles.side}>
          <div class={styles.top}>
            <p class="label">Vista previa · sin renderizar</p>
            <button type="button" class={styles.close} aria-label="Cerrar" onClick={closePreview}>
              ×
            </button>
          </div>
          <h3 class={styles.title}>
            {items().length} pieza{items().length > 1 ? "s" : ""} · ≈{" "}
            {Math.round(draftDuration(scale.data()!, source(), items()))} s{" "}
            <CloseBadge label={closeLabelOf(pieces())} />
          </h3>
          <div class={styles.progress} aria-hidden="true">
            <i style={{ width: `${percent()}%` }} />
          </div>
          <div class={styles.controls}>
            <button type="button" class={styles.playPause} onClick={togglePause}>
              {button()}
            </button>
            <button type="button" class={styles.control} onClick={() => player?.start(clipsFrom(0))}>
              ↺ Desde el principio
            </button>
          </div>
          <div class={styles.scroll} onScroll={() => setNoteIndex(null)}>
            <ol ref={(element) => (listElement = element)} class={styles.lines}>
              <For each={items()} keyed={false}>
                {(item, index) => (
                  <li class={styles.row}>
                    <Show
                      when={item().nuevo}
                      fallback={
                        <PartLine
                          item={item()}
                          index={index}
                          current={line() === index}
                          noteOpen={noteIndex() === index}
                          onPlay={() => player?.start(clipsFrom(index))}
                          onNote={() => setNoteIndex(noteIndex() === index ? null : index)}
                          onSaveNote={(note) => {
                            setNote(index, note);
                            setNoteIndex(null);
                          }}
                        />
                      }
                    >
                      <NewScene
                        item={item()}
                        index={index}
                        current={line() === index}
                        onFocus={() => showStill(index, item())}
                        onChange={(change) => {
                          const next = editItem(index, change);
                          const edited = next[index];
                          if (edited && !player?.isPlaying()) showStill(index, edited);
                        }}
                        onRemove={() => {
                          const next = items().filter((_item, position) => position !== index);
                          player?.stop();
                          save(next);
                        }}
                      />
                    </Show>
                    <button
                      type="button"
                      class={styles.addScene}
                      title="Sumar una escena nueva después de esta parte"
                      aria-label="Sumar una escena nueva después de esta parte"
                      onClick={() => {
                        const next = [...items()];
                        const scene: DraftItem = { nuevo: true, d: 3, texto: "", musica: false, sfx: false };
                        next.splice(index + 1, 0, scene);
                        save(next);
                        showStill(index + 1, scene);
                        setTimeout(
                          () =>
                            listElement
                              ?.querySelector<HTMLTextAreaElement>(`[data-scene-text="${index + 1}"]`)
                              ?.focus(),
                          30,
                        );
                      }}
                    >
                      <i>+</i>
                      <span>escena nueva</span>
                    </button>
                  </li>
                )}
              </For>
            </ol>
            <Show when={cuts().length}>
              <div class={styles.cuts}>
                <p class="label">Cortes nuevos · escuchá si quedan naturales</p>
                <For each={cuts()}>
                  {(cut) => (
                    <button type="button" class={styles.control} onClick={() => jump(cut)}>
                      ▶ {items()[cut]?.nuevo ? "escena nueva" : items()[cut]?.id} →{" "}
                      {items()[cut + 1]?.nuevo ? "escena nueva" : items()[cut + 1]?.id}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <Checks checks={checks()} />
          </div>
          <div class={styles.footer}>
            <button
              type="button"
              class={gold.gold}
              disabled={!!whyNot() || sending()}
              title={
                whyNot() ||
                (needsManualWork(items(), scale.projectId() ?? "")
                  ? "Tiene notas, escenas nuevas o partes de otro contenido: lo arma Claude y lo deja en Felia para revisar"
                  : "Claude arma el video de verdad y lo deja en Felia para revisar")
              }
              onClick={() => void render()}
            >
              <SparkIcon />
              Renderizar con Claude
            </button>
          </div>
        </div>
        <Show when={sending()}>
          <div class={styles.sending} role="status">
            <Mascot class={styles.mascot} />
            <p>Mandando a Claude…</p>
          </div>
        </Show>
      </div>
    </div>
  );
}

/** A line of the variant: tap it to play from there; its note for Claude opens under it. */
function PartLine(props: {
  item: DraftItem;
  index: number;
  current: boolean;
  noteOpen: boolean;
  onPlay: () => void;
  onNote: () => void;
  onSaveNote: (note: string) => void;
}): JSX.Element {
  const scale = useScale();
  const source = () => sourceById(scale.data()!.board, scale.previewSource() ?? "")!;
  const piece = createMemo(() => pieceOfItem(scale.data()!, source(), props.item));
  let noteField: HTMLTextAreaElement | undefined;
  return (
    <>
      <div
        class={[styles.part, { [styles.now as string]: props.current, [styles.missing as string]: !!piece()?.falta }]}
        style={piece() && !piece()?.falta ? pieceStyle(piece()!.tipo) : undefined}
        data-line={props.index}
      >
        <button type="button" class={styles.partPlay} onClick={props.onPlay} title="Reproducir desde acá">
          <b>{piece()?.id ?? props.item.id}</b>
          <span>
            {piece()?.falta && !piece()?.imported ? (piece()?.grabada ? "Sin editar · " : "Falta · ") : ""}
            {piece()?.texto}
            <Show when={piece()?.imported}>
              {(imported) => <span class={styles.from}>↗ {imported().boardName}</span>}
            </Show>
          </span>
        </button>
        <button
          type="button"
          class={[styles.noteButton, { [styles.hasNote as string]: !!props.item.nota }]}
          title={props.item.nota ? "Ver o cambiar la nota para Claude" : "Dejarle una nota a Claude sobre esta parte"}
          aria-label="Nota para Claude"
          aria-expanded={props.noteOpen ? "true" : "false"}
          onClick={props.onNote}
        >
          <NoteIcon />
        </button>
      </div>
      <Show when={props.item.nota && !props.noteOpen}>
        <button type="button" class={styles.noteShown} title="Cambiar la nota" onClick={props.onNote}>
          <NoteIcon />
          <span>{props.item.nota}</span>
        </button>
      </Show>
      <Show when={props.noteOpen}>
        <div class={styles.notePanel}>
          <p class="label">Nota para Claude · {piece()?.id}</p>
          <textarea
            ref={(element) => {
              noteField = element;
              setTimeout(() => {
                element.focus();
                element.setSelectionRange(element.value.length, element.value.length);
              }, 30);
            }}
            maxlength={NOTE_LIMIT}
            aria-label={`Nota para Claude sobre ${piece()?.id ?? "esta parte"}`}
            placeholder="Qué querés que Claude haga en esta parte. Ej.: poné un mate blanco con las letras animadas, porque acá aparezco con otra ropa"
            value={props.item.nota ?? ""}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                props.onSaveNote(event.currentTarget.value.trim().slice(0, NOTE_LIMIT));
              }
            }}
          />
          <div class={styles.noteActions}>
            <button
              type="button"
              class={styles.noteCancel}
              onClick={() => props.onSaveNote(props.item.nota ? "" : (props.item.nota ?? ""))}
            >
              {props.item.nota ? "Borrar nota" : "Cancelar"}
            </button>
            <button
              type="button"
              class={styles.noteSave}
              onClick={() => props.onSaveNote((noteField?.value ?? "").trim().slice(0, NOTE_LIMIT))}
            >
              Guardar
            </button>
          </div>
        </div>
      </Show>
    </>
  );
}

/** A new scene: how long it lasts, what should happen, music and sound effects. */
function NewScene(props: {
  item: DraftItem;
  index: number;
  current: boolean;
  onFocus: () => void;
  onChange: (change: Partial<DraftItem>) => void;
  onRemove: () => void;
}): JSX.Element {
  const seconds = () => props.item.d ?? 0;
  return (
    <div
      class={[styles.scene, { [styles.now as string]: props.current }]}
      data-line={props.index}
      onFocusIn={props.onFocus}
    >
      <div class={styles.sceneTop}>
        <b>✦ Escena nueva</b>
        <small>no está en el crudo: la hace Claude</small>
        <button
          type="button"
          class={styles.sceneRemove}
          title="Sacar la escena"
          aria-label="Sacar la escena nueva"
          onClick={props.onRemove}
        >
          ×
        </button>
      </div>
      <div class={styles.duration}>
        <div class={styles.range}>
          <input
            type="range"
            class={styles.slider}
            min="0"
            max={NEW_SCENE_MAX_SECONDS}
            step="0.1"
            value={seconds()}
            style={{ "--filled": `${seconds() * 10}%` }}
            aria-label="Cuánto dura la escena, en segundos"
            onInput={(event) => props.onChange({ d: Math.round(Number(event.currentTarget.value) * 10) / 10 })}
          />
          <div class={styles.ticks} aria-hidden="true">
            <For each={SECOND_MARKS}>
              {(second) => <i data-big={second % 5 ? undefined : ""} style={{ left: `${second * 10}%` }} />}
            </For>
            <For each={[0, 5, 10]}>{(second) => <span style={{ left: `${second * 10}%` }}>{second} s</span>}</For>
          </div>
        </div>
        <output>
          {decimalComma(seconds())}
          <small>s</small>
        </output>
      </div>
      <textarea
        data-scene-text={props.index}
        rows="2"
        maxlength={NOTE_LIMIT}
        aria-label="Qué querés que pase en la escena nueva"
        placeholder="Qué querés que pase acá. Ej.: pantalla de 3 s con texto animado: comentá la palabra Claude"
        value={props.item.texto ?? ""}
        onInput={(event) => props.onChange({ texto: event.currentTarget.value.slice(0, NOTE_LIMIT) })}
      />
      <div class={styles.switches}>
        <label>
          <button
            type="button"
            class={toggle.switch}
            role="switch"
            aria-checked={props.item.musica ? "true" : "false"}
            onClick={() => props.onChange({ musica: !props.item.musica })}
          >
            <i />
          </button>
          Música
        </label>
        <label>
          <button
            type="button"
            class={toggle.switch}
            role="switch"
            aria-checked={props.item.sfx ? "true" : "false"}
            onClick={() => props.onChange({ sfx: !props.item.sfx })}
          >
            <i />
          </button>
          Efectos de sonido
        </label>
      </div>
    </div>
  );
}
