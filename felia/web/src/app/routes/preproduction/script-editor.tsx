/**
 * The open script: its title and idea, how long it takes at the person's rate, and its lines ready to say: the hook (and
 * up to 2 extra hooks for Trial Reels), the body and the final question (with the other options Claude proposed). Every
 * line is edited in place and saves by itself; the saves go in a queue and each one sends the version it had, so if
 * Claude (or another tab) saved in between the server answers 409 and the page shows that version instead of
 * overwriting it. Below: «Copiar guion», «Otra versión», «Ya lo grabé», «Leer mientras grabo» and «Editar a escala».
 *
 * The lines are `contenteditable`: their HTML is set once when the editor mounts (the page mounts a new editor for each
 * version that comes from the server) and read back from the DOM, so the caret never jumps while the person types.
 */
import { For, Show, createSignal, flush, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ApiError } from "../../api/api-client.ts";
import type { Script, ScriptEdit, ScriptStatus, ScriptVariant } from "../../api/queries/scripts.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import { ScaleIcon } from "../../components/icons.tsx";
import { openScriptProjectDialog } from "../library/project-dialog.ts";
import { copyText } from "../../lib/share.ts";
import { AUTOSAVE_DELAY_MS, MAX_EXTRA_HOOKS } from "./preproduction-constants.ts";
import { MicrophoneIcon, SparklesIcon } from "./preproduction-icons.tsx";
import { ReadingMode, type ReadingScript } from "./reading/reading-mode.tsx";
import {
  anotherVersionRequest,
  extraHookRequest,
  formatMinutesSeconds,
  measureScript,
  plainTextOf,
  scriptHtml,
  scriptTextToCopy,
  storedTextOf,
} from "./script-text.ts";
import styles from "./preproduction.module.css";

/** The length the meter compares with when the script does not say it. */
const FALLBACK_REQUESTED_SECONDS = 60;
const SCROLL_DELAY_MS = 60;
const SCRIPT_SECTION_ID = "guion-abierto";

/** What the editor tells the page. */
export interface ScriptEditorEvents {
  /** The server saved a change: the new version (to keep the cache and the list in step). */
  onSaved: (saved: Script) => void;
  /** The server answered 409: show the version it has now. */
  onConflict: () => Promise<void>;
  /** Saves the change through the API. */
  send: (id: string, edit: ScriptEdit & { editado_base: number | undefined }) => Promise<Script>;
  /** «Otra versión»: copies the request and waits for the new script. */
  onAnotherVersion: (request: string) => void;
  /** Copies a request for Claude's chat. */
  askClaude: (request: string) => void;
  /** «Tu idea: …»: puts the idea back in the composer. */
  onUseIdea: (idea: string) => void;
  toast: (text: string, durationMs?: number) => void;
  toastError: (text: string) => void;
  /** «Leer mientras grabo» opened or closed (the page does not refresh the script while it is open). */
  onReadingChange: (open: boolean) => void;
}

/** An extra hook on the page, with a key so adding or removing one keeps the others' DOM. */
interface VariantRow {
  key: number;
  initial: string;
  /** What Claude saved with it (the card's text and the angle), sent back unchanged. */
  saved: ScriptVariant;
}

/** What an editable line saves (its key words kept), or "" for a line not on screen. */
const textOf = (element: HTMLElement | undefined): string => (element ? storedTextOf(element.innerHTML) : "");
/** An editable line as plain text, for what is copied. */
const plainOf = (element: HTMLElement | undefined): string => plainTextOf(textOf(element));
/** Enter leaves the line (a line is one sentence block; the save happens on leaving). */
function blurOnEnter(event: KeyboardEvent): void {
  if (event.key === "Enter") {
    event.preventDefault();
    (event.currentTarget as HTMLElement).blur();
  }
}

/**
 * The editor of one version of one script.
 *
 * @param props the script, the person's rate, whether Felia is on, its Contenido a escala project (if any) and the
 *   page's {@link ScriptEditorEvents}.
 * @returns the section.
 */
export function ScriptEditor(
  props: {
    script: Script;
    wordsPerSecond: number;
    online: boolean;
    projectId: string | null;
  } & ScriptEditorEvents,
): JSX.Element {
  // The version on screen: plain values the save queue reads right away, and signals for what the page shows.
  const draft: Omit<Script, "editado" | "estado"> & { editado: number | undefined; estado: ScriptStatus | undefined } =
    { ...props.script, editado: props.script.editado, estado: props.script.estado };
  const [status, setStatus] = createSignal<ScriptStatus>(draft.estado ?? "por grabar");
  const [closings, setClosings] = createSignal<{ chosen: string; others: string[]; key: number }>({
    chosen: draft.cierre ?? "",
    others: [...(draft.cierres_extra ?? [])],
    key: 0,
  });
  let nextVariantKey = 0;
  const variantRow = (saved: ScriptVariant): VariantRow => ({
    key: nextVariantKey++,
    initial: saved.dice ?? "",
    saved,
  });
  const [variants, setVariants] = createSignal<VariantRow[]>((draft.variantes ?? []).map(variantRow));
  const [lineTexts, setLineTexts] = createSignal<string[]>([]);
  const [variantFilled, setVariantFilled] = createSignal<boolean[]>([]);
  const [reading, setReading] = createSignal<ReadingScript | null>(null);

  const hookIndex = draft.elegido ?? 0;
  const hookHtml = draft.ganchos[hookIndex]?.dice ?? "";
  const partHtml = draft.partes.map((part) => part.texto ?? "");

  let hookLine!: HTMLElement;
  let closingLine: HTMLElement | undefined;
  const partLines: HTMLElement[] = [];
  const variantLines = new Map<number, HTMLElement>();

  /** The hook, the body and the final question as they are on screen now. */
  const currentTexts = () => ({
    hook: textOf(hookLine),
    parts: partLines.map(textOf),
    closing: textOf(closingLine),
  });
  const readVariants = (): ScriptVariant[] =>
    variants().map((row) => ({ ...row.saved, dice: textOf(variantLines.get(row.key)) }));
  const textsKey = () => JSON.stringify(currentTexts());
  const variantsKey = () =>
    JSON.stringify(
      readVariants()
        .filter((variant) => variant.dice)
        .map((variant) => variant.dice),
    );

  let lastSavedTexts = "";
  let lastSavedVariants = "";
  let textsTimer: ReturnType<typeof setTimeout> | undefined;
  let variantsTimer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();

  function refreshMeter(): void {
    const texts = currentTexts();
    setLineTexts([texts.hook, ...texts.parts, texts.closing]);
    setVariantFilled(variants().map((row) => !!textOf(variantLines.get(row.key))));
  }

  /** Queues a save; each one waits for the previous and sends the version it had. */
  function save(edit: ScriptEdit): Promise<void> {
    queue = queue.then(async () => {
      try {
        const saved = await props.send(draft.id, { ...edit, editado_base: draft.editado });
        draft.editado = saved.editado;
        draft.estado = saved.estado;
        setStatus(saved.estado ?? "por grabar");
        props.onSaved(saved);
      } catch (saveError) {
        if (saveError instanceof ApiError && saveError.status === 409) {
          props.toast(
            "Mientras editabas, el guion cambió (lo guardó Claude u otra pestaña). Te muestro la versión de ahora: volvé a hacer tu cambio.",
            9000,
          );
          await props.onConflict();
        } else {
          console.error(`preproduction:save no se pudo guardar el guion ${draft.id}`, saveError);
          props.toastError(`No se pudo guardar: ${messageForPerson(saveError)}`);
        }
      }
    });
    return queue;
  }

  function saveTexts(): Promise<void> {
    clearTimeout(textsTimer);
    const key = textsKey();
    if (key === lastSavedTexts) return queue;
    lastSavedTexts = key;
    const texts = currentTexts();
    return save({ gancho: texts.hook, partes: texts.parts, cierre: texts.closing });
  }

  function saveVariants(): Promise<void> {
    clearTimeout(variantsTimer);
    const key = variantsKey();
    if (key === lastSavedVariants) return queue;
    lastSavedVariants = key;
    const filled = readVariants().filter((variant) => variant.dice);
    return save({
      variantes: filled.map((variant) => ({
        dice: variant.dice ?? "",
        ...(variant.placa ? { placa: variant.placa } : {}),
        ...(variant.angulo ? { angulo: variant.angulo } : {}),
      })),
    });
  }

  function onLineInput(): void {
    refreshMeter();
    clearTimeout(textsTimer);
    textsTimer = setTimeout(() => void saveTexts(), AUTOSAVE_DELAY_MS);
  }
  function onVariantInput(): void {
    refreshMeter();
    clearTimeout(variantsTimer);
    variantsTimer = setTimeout(() => void saveVariants(), AUTOSAVE_DELAY_MS);
  }

  function addVariant(): void {
    const kept = readVariants().filter((variant) => variant.dice);
    if (kept.length >= MAX_EXTRA_HOOKS) return;
    setVariants([...kept.map(variantRow), variantRow({ dice: "" })]);
    flush();
    refreshMeter();
    const last = variants().at(-1);
    if (last) variantLines.get(last.key)?.focus();
  }

  function removeVariant(key: number): void {
    const remaining = variants()
      .filter((row) => row.key !== key)
      .map((row) => ({ ...row.saved, dice: textOf(variantLines.get(row.key)) }));
    variantLines.delete(key);
    setVariants(remaining.map(variantRow));
    flush();
    refreshMeter();
    void saveVariants();
  }

  function chooseClosing(index: number): void {
    const current = closings();
    const others = [...current.others];
    const picked = others[index];
    if (!picked) return;
    const chosenNow = textOf(closingLine);
    if (chosenNow) others[index] = chosenNow;
    else others.splice(index, 1);
    setClosings({ chosen: picked, others, key: current.key + 1 });
    flush();
    refreshMeter();
    lastSavedTexts = textsKey();
    void save({ cierre: picked, cierres_extra: others });
    props.toast("Listo: esa es ahora la pregunta final.");
  }

  async function copyScript(): Promise<void> {
    const { text, hooks } = scriptTextToCopy({
      title: plainTextOf(draft.titulo) || "Tu guion",
      hook: plainOf(hookLine),
      extraHooks: variants().map((row) => plainOf(variantLines.get(row.key))),
      lines: partLines.map(plainOf),
      closing: plainOf(closingLine),
    });
    if (!(await copyText(text))) {
      props.toastError("No se pudo copiar el guion: el navegador no dejó usar el portapapeles. Probá de nuevo.");
      return;
    }
    props.toast(hooks > 1 ? `Copiado: ${hooks} ganchos + guion` : "Copiado: pegalo donde quieras.");
  }

  async function openReading(): Promise<void> {
    await Promise.all([saveTexts(), saveVariants()]);
    const texts = currentTexts();
    props.onReadingChange(true);
    setReading({
      title: plainTextOf(draft.titulo) || "Tu guion",
      hooks: [texts.hook, ...readVariants().map((variant) => variant.dice ?? "")].filter(Boolean),
      lines: texts.parts,
      closing: texts.closing,
    });
  }

  function closeReading(): void {
    setReading(null);
    props.onReadingChange(false);
  }

  async function markRecordedFromReading(): Promise<boolean> {
    await save({ estado: "grabado" });
    return draft.estado === "grabado";
  }

  function openScale(): void {
    if (props.projectId) {
      location.href = `/scale?p=${encodeURIComponent(props.projectId)}`;
      return;
    }
    const title = plainTextOf(draft.titulo) || "Tu guion";
    const lines = [hookLine, ...partLines, closingLine].map(plainOf).filter(Boolean);
    const hooks = readVariants()
      .map((variant) => plainTextOf(variant.dice))
      .filter(Boolean);
    openScriptProjectDialog({ id: draft.id, title, lines, hooks }).catch((dialogError: unknown) => {
      console.error(
        `preproduction:openScale no se pudo abrir el diálogo de proyecto del guion ${draft.id}`,
        dialogError,
      );
      props.toastError(`No se pudo abrir Contenido a escala: ${messageForPerson(dialogError)}`);
    });
  }

  onSettled(() => {
    refreshMeter();
    // what is on screen is what is saved: opening the script (or reading it) sends nothing
    lastSavedTexts = textsKey();
    lastSavedVariants = variantsKey();
    return () => {
      clearTimeout(textsTimer);
      clearTimeout(variantsTimer);
    };
  });

  const requestedSeconds = () => draft.segundos || FALLBACK_REQUESTED_SECONDS;
  const measure = () => measureScript(lineTexts(), props.wordsPerSecond, requestedSeconds());
  const startOf = (line: number) => formatMinutesSeconds(measure().starts[line] ?? 0);
  const recorded = () => status() === "grabado";
  const variantsNote = () => {
    const filled = variantFilled();
    const allFilled = filled.every(Boolean);
    if (variants().length >= MAX_EXTRA_HOOKS)
      return allFilled
        ? "Tenés 3 ganchos: publicá los 3 en Trial Reels y el que más enganche pasalo a tu perfil."
        : "Escribí el gancho nuevo arriba, o quitalo con la ×.";
    return variants().length
      ? "Uno más y tenés 3 para Trial Reels."
      : "Para Trial Reels: grabá 3 ganchos y publicá un video con cada uno. El que más enganche va a tu perfil.";
  };

  return (
    <section class={styles.scriptSection} id={SCRIPT_SECTION_ID} aria-label="Guion abierto">
      <h2 class={styles.scriptTitle} innerHTML={scriptHtml(draft.titulo) || "Tu guion"} />
      <Show when={draft.idea}>
        <button
          type="button"
          class={styles.ideaButton}
          title="Tocá para cambiar la idea y escribir otro guion"
          onClick={() => props.onUseIdea(draft.idea ?? "")}
        >
          Tu idea: {(draft.idea ?? "").replace(/\s+/g, " ")}
        </button>
      </Show>
      <div class={styles.meter}>
        <b>
          {measure().words} palabras · dura ≈ {formatMinutesSeconds(measure().seconds)} a tu ritmo · pediste{" "}
          {requestedSeconds()} s
        </b>
        <div class={styles.meterTrack}>
          <i
            style={{
              width: `${Math.min(100, (measure().seconds / requestedSeconds()) * 100)}%`,
              background: measure().close ? "#2f6b2a" : "#c27c0e",
            }}
          />
        </div>
      </div>
      <ol class={styles.lines} aria-label="Tu guion">
        <li class={[styles.line, styles.lineHook]}>
          <span class={styles.lineTime}>
            <span>{startOf(0)}</span>
            <small>{variants().length ? "G1 · Trial Reel" : "Gancho"}</small>
          </span>
          <p
            class={styles.lineText}
            ref={(element) => (hookLine = element)}
            contenteditable="true"
            spellcheck={false}
            role="textbox"
            aria-label="Gancho"
            innerHTML={scriptHtml(hookHtml)}
            onInput={onLineInput}
            onFocusOut={() => void saveTexts()}
            onKeyDown={blurOnEnter}
          />
        </li>
        <li class={styles.variants}>
          <For each={variants()} keyed={(row) => row.key}>
            {(row, index) => (
              <div class={styles.variant}>
                <span class={styles.variantLabel}>
                  G{index() + 2}
                  <small>Trial Reel</small>
                </span>
                <p
                  class={styles.variantText}
                  ref={(element) => variantLines.set(row().key, element)}
                  contenteditable="true"
                  spellcheck={false}
                  role="textbox"
                  aria-label={`Gancho ${index() + 2}`}
                  data-placeholder="Escribí otra forma de arrancar el video…"
                  innerHTML={scriptHtml(row().initial)}
                  onInput={onVariantInput}
                  onFocusOut={() => void saveVariants()}
                  onKeyDown={blurOnEnter}
                />
                <button
                  type="button"
                  class={styles.removeVariant}
                  title="Quitar este gancho"
                  aria-label={`Quitar el gancho ${index() + 2}`}
                  onClick={() => removeVariant(row().key)}
                >
                  ×
                </button>
              </div>
            )}
          </For>
          <div class={styles.variantActions}>
            <Show when={variants().length < MAX_EXTRA_HOOKS}>
              <button type="button" class={[styles.button, styles.buttonSmall]} onClick={addVariant}>
                + Gancho extra
              </button>
              <button
                type="button"
                class={[styles.button, styles.buttonSmall, styles.buttonClaude]}
                title="Copia el pedido para el chat de Claude"
                onClick={() => props.askClaude(extraHookRequest(draft.titulo))}
              >
                <SparklesIcon />
                Con Claude
              </button>
            </Show>
            <span class={styles.note}>{variantsNote()}</span>
          </div>
        </li>
        <For each={partHtml}>
          {(html, index) => (
            <li class={styles.line}>
              <span class={styles.lineTime}>
                <span>{startOf(index() + 1)}</span>
              </span>
              <p
                class={styles.lineText}
                ref={(element) => (partLines[index()] = element)}
                contenteditable="true"
                spellcheck={false}
                role="textbox"
                aria-label={`Línea ${index() + 1}`}
                innerHTML={scriptHtml(html)}
                onInput={onLineInput}
                onFocusOut={() => void saveTexts()}
                onKeyDown={blurOnEnter}
              />
            </li>
          )}
        </For>
        <Show when={closings()} keyed>
          {(closing) => (
            <>
              <li class={[styles.line, styles.lineClosing]}>
                <span class={styles.lineTime}>
                  <span>{startOf(partHtml.length + 1)}</span>
                  <small>{closing.others.length ? "Pregunta final · elegida" : "Pregunta final"}</small>
                </span>
                <p
                  class={styles.lineText}
                  ref={(element) => (closingLine = element)}
                  contenteditable="true"
                  spellcheck={false}
                  role="textbox"
                  aria-label="Pregunta final"
                  data-placeholder="Una pregunta abierta sobre el tema, para que te comenten…"
                  innerHTML={scriptHtml(closing.chosen)}
                  onInput={onLineInput}
                  onFocusOut={() => void saveTexts()}
                  onKeyDown={blurOnEnter}
                />
              </li>
              <Show when={closing.others.length}>
                <li class={styles.closings}>
                  <For each={closing.others}>
                    {(other, index) => (
                      <div class={styles.closingOption}>
                        <span class={styles.variantLabel}>
                          P{index() + 2}
                          <small>Opción</small>
                        </span>
                        <p class={styles.closingText} innerHTML={scriptHtml(other)} />
                        <button
                          type="button"
                          class={[styles.button, styles.buttonSmall]}
                          title="Usar esta como pregunta final"
                          onClick={() => chooseClosing(index())}
                        >
                          Elegir
                        </button>
                      </div>
                    )}
                  </For>
                  <span class={[styles.note, styles.closingsNote]}>
                    Elegí la pregunta final que más te guste: la elegida es la que se copia y se lee mientras grabás.
                  </span>
                </li>
              </Show>
            </>
          )}
        </Show>
      </ol>
      <div class={styles.actions}>
        <button type="button" class={[styles.button, styles.buttonInk]} onClick={() => void copyScript()}>
          Copiar guion
        </button>
        <button
          type="button"
          class={styles.button}
          disabled={!props.online}
          onClick={() => props.onAnotherVersion(anotherVersionRequest(draft.titulo, draft.segundos || 30))}
        >
          Otra versión
        </button>
        <button
          type="button"
          class={[styles.button, recorded() && styles.recorded]}
          disabled={!props.online}
          title={recorded() ? "Tocá para dejarlo otra vez como «por grabar»" : undefined}
          aria-label={recorded() ? "✓ Ya lo grabaste" : "Ya lo grabé"}
          onClick={() => void save({ estado: recorded() ? "por grabar" : "grabado" })}
        >
          <Show when={recorded()} fallback="Ya lo grabé">
            <span class={styles.recordedDone}>✓ Ya lo grabaste</span>
            <span class={styles.recordedRedo} aria-hidden="true">
              ¿Volver a grabar?
            </span>
          </Show>
        </button>
        <button
          type="button"
          class={[styles.button, styles.golden]}
          title="La compu te dice cada frase y te avisa cuando la dijiste completa"
          onClick={() => void openReading()}
        >
          <MicrophoneIcon />
          Leer mientras grabo
        </button>
        <button
          type="button"
          class={[styles.button, (recorded() || !!props.projectId) && styles.golden]}
          title={
            props.projectId
              ? "Este guion ya tiene su proyecto en Contenido a escala"
              : "Cargá lo que grabaste y Claude lo corta en muchos videos"
          }
          onClick={openScale}
        >
          <ScaleIcon />
          <span>{props.projectId ? "Abrir en Contenido a escala" : "Editar a escala"}</span>
        </button>
      </div>
      <p class={styles.note}>Tocá cualquier línea para cambiarla: se guarda sola.</p>
      <Show when={reading()} keyed>
        {(script) => (
          <ReadingMode
            script={script}
            recorded={recorded()}
            onMarkRecorded={markRecordedFromReading}
            onClose={closeReading}
          />
        )}
      </Show>
    </section>
  );
}

/** Scrolls the page to the open script (after opening one from the list or when Claude saved a new one). */
export function scrollToScript(): void {
  setTimeout(
    () => document.getElementById(SCRIPT_SECTION_ID)?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
    SCROLL_DELAY_MS,
  );
}
