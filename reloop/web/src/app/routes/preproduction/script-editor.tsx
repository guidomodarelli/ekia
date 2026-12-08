/**
 * The open script: its title and idea, how long it takes at the person's rate, and its lines ready to say: the hook (and
 * up to 2 extra hooks for Trial Reels), the body and the final question (with the other options Claude proposed). Every
 * line is edited in place and saves by itself; the saves go in a queue and each one sends the version it had, so if
 * Claude (or another tab) saved in between the server answers 409 and the page shows that version instead of
 * overwriting it. Under each phrase with shots, how each one is recorded (it opens «Movimiento de cámara» on that shot).
 * Below: «Copiar guion», «Otra versión», «Ya lo grabé», «Leer mientras grabo» and «Editar a escala».
 *
 * The lines are `contenteditable`: their HTML is set once when the line mounts (the page mounts a new editor for each
 * version that comes from the server, with a new `key`) and read back from the DOM, so the caret never jumps while the
 * person types.
 */
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cn } from "cn";
import { useNavigate } from "@tanstack/react-router";
import { Video, X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { ProgressBar } from "../../../ui/feedback.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import type { Script, ScriptEdit, ScriptStatus, ScriptVariant, Shot } from "../../api/queries/scripts.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import { ScaleIcon } from "../../components/icons.tsx";
import { useProjectDialogs } from "../../components/project-dialogs.tsx";
import { copyText } from "../../lib/share.ts";
import type { CameraLine } from "./camera/camera-steps.ts";
import { CameraViewer } from "./camera/camera-viewer.tsx";
import { shotSummary } from "./camera/shot-words.ts";
import { AUTOSAVE_DELAY_MS, MAX_EXTRA_HOOKS } from "./preproduction-constants.ts";
import { MicrophoneIcon, SparklesIcon } from "./preproduction-icons.tsx";
import { ReadingMode, type ReadingScript } from "./reading/reading-mode.tsx";
import { ScriptDecisions, type ScriptDecisionEdit, type ScriptDecisionValues } from "./script-decisions.tsx";
import type { RecordingPlan } from "../../api/queries/scripts.ts";
import { RecordingPlanSection } from "./recording-plan-section.tsx";
import { followHook, planOf, planRequest, promisesResources, resourceRequest, resourcesOf } from "./recording-model.ts";
import { ScriptStoriesSection } from "./script-stories-section.tsx";
import { ShareResourcesSection } from "./share-resources-section.tsx";
import { useRecordingPlan } from "./use-recording-plan.ts";
import { useShareResources } from "./use-share-resources.ts";
import { closingTexts } from "./script-intent-model.ts";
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

/** The length the meter compares with when the script does not say it. */
const FALLBACK_REQUESTED_SECONDS = 60;
/** The length «Otra versión» asks for when the script does not say it. */
const FALLBACK_VERSION_SECONDS = 30;
const SCROLL_DELAY_MS = 60;
export const SCRIPT_SECTION_ID = "guion-abierto";
const CONFLICT_TOAST_MS = 9000;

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
  /**
   * «Leer mientras grabo» or «Movimiento de cámara» opened or closed (the page does not refresh the script while one
   * of them is open: a new version would close it).
   */
  onReadingChange: (open: boolean) => void;
}

/** An extra hook on the page, with a key so adding or removing one keeps the others' DOM. */
interface VariantRow {
  key: number;
  initial: string;
  /** What Claude saved with it (the card's text and the angle), sent back unchanged. */
  saved: ScriptVariant;
}

/** The final question and the other options; `key` changes when one is chosen, so the line takes the new text. */
interface Closings {
  chosen: string;
  others: string[];
  key: number;
}

const DECISION_KEYS = ["intencion", "forma", "pedido"] as const;

/** Which of the three decisions an edit carries. */
const decisionKeysOf = (edit: ScriptEdit): (typeof DECISION_KEYS)[number][] =>
  DECISION_KEYS.filter((key) => key in edit);

/** The intention, the format and the request a script has ("" and an empty request in one saved before them). */
const decisionsOf = (script: Script): ScriptDecisionValues => ({
  intencion: script.intencion ?? "",
  forma: script.forma ?? "",
  pedido: {
    tipo: script.pedido?.tipo ?? "",
    palabra: script.pedido?.palabra ?? "",
    que: script.pedido?.que ?? "",
  },
});

/** What an editable line saves (its key words kept), or "" for a line not on screen. */
const textOf = (element: HTMLElement | null | undefined): string => (element ? storedTextOf(element.innerHTML) : "");
/** An editable line as plain text, for what is copied. */
const plainOf = (element: HTMLElement | null | undefined): string => plainTextOf(textOf(element));
/** Enter leaves the line (a line is one sentence block; the save happens on leaving). */
function blurOnEnter(event: KeyboardEvent<HTMLElement>): void {
  if (event.key === "Enter") {
    event.preventDefault();
    event.currentTarget.blur();
  }
}

/** The look the key words (`<em>`) have in every text of the script. */
const KEY_WORDS = "[&_em]:font-bold [&_em]:not-italic [&_em]:text-primary";
/** An editable line: a hover tint, the ring's focus and its placeholder while empty. */
const EDITABLE = cn(
  "min-h-[1.45em] rounded-sm text-[16.5px] leading-[1.45] text-foreground [overflow-wrap:anywhere] outline-none",
  "hover:bg-muted/50 focus:outline-2 focus:outline-offset-2 focus:outline-ring",
  "empty:before:font-normal empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]",
  KEY_WORDS,
);
/** The two columns of a line: when it starts (and its label) and the text. */
const LINE_GRID =
  "grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-[18px] gap-y-1.5 sm:grid-cols-[44px_minmax(0,1fr)] lg:grid-cols-[52px_minmax(0,1fr)]";
/** The same, with a button at the end (an extra hook, another final question). */
const OPTION_GRID =
  "grid grid-cols-[40px_minmax(0,1fr)_auto] gap-x-[18px] gap-y-1.5 sm:grid-cols-[44px_minmax(0,1fr)_auto] lg:grid-cols-[52px_minmax(0,1fr)_auto]";
/** What sits under the first column (the notes of the extra hooks and the final questions). */
const UNDER_FIRST_COLUMN = "pl-[58px] sm:pl-[62px] lg:pl-[70px]";

/** The bottom buttons (ReUI's `lg`): on the phone they go two per row and a long name wraps instead of overflowing. */
const ACTION = "max-sm:h-auto max-sm:min-h-9 max-sm:min-w-0 max-sm:py-1.5 max-sm:whitespace-normal";

/** An editable line: its name, its first HTML and what to do as the person types and leaves. */
function EditableLine({
  label,
  html,
  placeholder,
  className,
  lineRef,
  onInput,
  onLeave,
}: {
  label: string;
  html: string;
  placeholder?: string;
  className?: string;
  lineRef: (element: HTMLParagraphElement | null) => void;
  onInput: () => void;
  onLeave: () => void;
}) {
  return (
    <p
      ref={lineRef}
      className={cn(EDITABLE, className)}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-label={label}
      data-placeholder={placeholder}
      dangerouslySetInnerHTML={{ __html: scriptHtml(html) }}
      onInput={onInput}
      onBlur={onLeave}
      onKeyDown={blurOnEnter}
    />
  );
}

/** When a line starts and, under it, its label. */
function LineTime({ start, label }: { start: string; label?: ReactNode }) {
  return (
    <span className="pt-1 text-xs font-medium text-muted-foreground">
      <span>{start}</span>
      {label ? <small className="mt-[3px] block text-[9px] font-medium text-warning-foreground">{label}</small> : null}
    </span>
  );
}

/** The label of an extra hook or another final question: «G2 · Trial Reel», «P2 · Opción». */
function OptionLabel({ name, detail, className }: { name: string; detail: string; className?: string }) {
  return (
    <span className={cn("pt-[5px] text-[11px] font-medium tracking-[0.04em] text-warning-foreground", className)}>
      {name}
      <small className="mt-[3px] block text-[9px] font-medium tracking-normal">{detail}</small>
    </span>
  );
}

/** «plano medio · sillón» → «Plano medio · sillón». */
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * How a phrase is recorded, right under it (Guido, 30/11/2026: «al lado de cada frase»): one button per shot, in short
 * («Plano medio · sillón»; numbered when the phrase has several), that opens «Movimiento de cámara» on that very shot.
 * Nothing for a phrase without shots. The buttons are the phrase's siblings, not inside it: a tap on the text still
 * edits it.
 *
 * @param props the phrase as said in a sentence («la línea 2»), its shots and what a tap on one does.
 * @returns the buttons, or nothing without shots.
 */
function PhraseShots({
  phraseName,
  shots,
  onOpen,
}: {
  phraseName: string;
  shots: readonly Shot[];
  onOpen: (shotIndex: number) => void;
}) {
  if (!shots.length) return null;
  return (
    <div className="mt-1 -ml-2 flex flex-wrap gap-x-1 gap-y-0.5">
      {shots.map((shot, index) => {
        const summary = shotSummary(shot);
        const which = shots.length > 1 ? `, toma ${index + 1} de ${shots.length}` : "";
        return (
          <Button
            key={index}
            variant="ghost"
            size="xs"
            aria-label={`Ver cómo grabar ${phraseName}${which}: ${summary}`}
            title="Ver el movimiento de cámara de esta toma"
            className="h-auto min-h-6 max-w-full justify-start py-0.5 text-left whitespace-normal text-muted-foreground hover:text-primary"
            onClick={() => onOpen(index)}
          >
            <Video aria-hidden="true" />
            {shots.length > 1 ? `${index + 1} · ` : ""}
            {capitalized(summary)}
          </Button>
        );
      })}
    </div>
  );
}

/**
 * The editor of one version of one script.
 *
 * @param props the script, the person's rate, whether Reloop is on, its Contenido a escala project (if any) and the
 *   page's {@link ScriptEditorEvents}.
 * @returns the section.
 */
export function ScriptEditor({
  script,
  wordsPerSecond,
  online,
  projectId,
  onSaved,
  onConflict,
  send,
  onAnotherVersion,
  askClaude,
  onUseIdea,
  onReadingChange,
}: {
  script: Script;
  wordsPerSecond: number;
  online: boolean;
  projectId: string | null;
} & ScriptEditorEvents) {
  const projectDialogs = useProjectDialogs();
  const navigate = useNavigate();
  // What the save queue reads right away (the version it sends); the status the page shows is state.
  /** How many saves of each decision were asked for and have not answered yet: a newer choice still in flight wins over any answer. */
  const pendingDecisions = useRef({ intencion: 0, forma: 0, pedido: 0 });
  const saving = useRef({ editado: script.editado, estado: script.estado, queue: Promise.resolve() });
  const [status, setStatus] = useState<ScriptStatus>(script.estado ?? "por grabar");
  const [closings, setClosings] = useState<Closings>(() => ({
    chosen: script.cierre ?? "",
    others: [...(script.cierres_extra ?? [])],
    key: 0,
  }));
  const [decisions, setDecisions] = useState<ScriptDecisionValues>(() => decisionsOf(script));
  const nextVariantKey = useRef(0);
  const [variants, setVariants] = useState<VariantRow[]>(() =>
    (script.variantes ?? []).map((saved, index) => ({ key: -1 - index, initial: saved.dice ?? "", saved })),
  );
  const [lineTexts, setLineTexts] = useState<string[]>([]);
  /** The plain text of each extra hook row and of the first hook, as they are on screen (what «Gancho que recomendamos» offers). */
  const [variantTexts, setVariantTexts] = useState<string[]>(() =>
    (script.variantes ?? []).map((saved) => plainTextOf(saved.dice)),
  );
  const variantFilled = variantTexts.map(Boolean);
  /**
   * The keys of the extra hook rows that have text, in order: G2 is the first. «Para grabar» keeps its recommended hook
   * by that number, so when this list changes the recommendation follows the same row (`followHook`).
   */
  const hookKeys = useRef<number[]>(
    (script.variantes ?? []).flatMap((saved, index) => (saved.dice ? [-1 - index] : [])),
  );
  const [reading, setReading] = useState<ReadingScript | null>(null);
  /** «Movimiento de cámara» open: the lines as they were on screen and the phrase and shot it opened on. */
  const [camera, setCamera] = useState<{ lines: CameraLine[]; start: string; shot: number } | null>(null);

  const recordingPlan = useRecordingPlan(planOf(script), save);
  const shareResources = useShareResources(script.id, resourcesOf(script), save);

  const hookHtml = script.ganchos[script.elegido ?? 0]?.dice ?? "";
  const hookShots = script.ganchos[script.elegido ?? 0]?.tomas ?? [];
  const closingShots = script.cierre_tomas ?? [];
  const partHtml = script.partes.map((part) => part.texto ?? "");
  const title = plainTextOf(script.titulo) || "Tu guion";
  /** What the last line is called and says: it follows what the script asks the viewer at the end. */
  const closing = closingTexts(decisions.pedido.tipo);

  // The lines on screen (their DOM is the truth while the person types).
  const lines = useRef<{
    hook: HTMLElement | null;
    closing: HTMLElement | null;
    parts: (HTMLElement | null)[];
    variants: Map<number, HTMLElement>;
  }>({ hook: null, closing: null, parts: [], variants: new Map() });
  const autosave = useRef<{
    lastTexts: string;
    lastVariants: string;
    textsTimer?: ReturnType<typeof setTimeout>;
    variantsTimer?: ReturnType<typeof setTimeout>;
  }>({ lastTexts: "", lastVariants: "" });

  const variantRow = (saved: ScriptVariant): VariantRow => ({
    key: nextVariantKey.current++,
    initial: saved.dice ?? "",
    saved,
  });

  /** The hook, the body and the final question as they are on screen now. */
  const currentTexts = () => ({
    hook: textOf(lines.current.hook),
    parts: partHtml.map((_, index) => textOf(lines.current.parts[index])),
    closing: textOf(lines.current.closing),
  });
  const readVariants = (rows: readonly VariantRow[] = variants): ScriptVariant[] =>
    rows.map((row) => ({ ...row.saved, dice: textOf(lines.current.variants.get(row.key)) }));
  const textsKey = () => JSON.stringify(currentTexts());
  const variantsKey = (rows: readonly VariantRow[] = variants) =>
    JSON.stringify(
      readVariants(rows)
        .filter((variant) => variant.dice)
        .map((variant) => variant.dice),
    );

  function refreshMeter(rows: readonly VariantRow[] = variants): void {
    const texts = currentTexts();
    setLineTexts([texts.hook, ...texts.parts, texts.closing]);
    setVariantTexts(rows.map((row) => plainOf(lines.current.variants.get(row.key))));
  }

  /**
   * Queues a save; each one waits for the previous and sends the version it had. `report` (only «Para grabar» and the
   * resources use it) is told whether the server took it: a failed save or a 409 is `false`.
   */
  function save(edit: ScriptEdit, report?: (saved: boolean) => void): Promise<void> {
    const state = saving.current;
    state.queue = state.queue.then(async () => {
      try {
        const saved = await send(script.id, { ...edit, editado_base: state.editado });
        state.editado = saved.editado;
        state.estado = saved.estado;
        setStatus(saved.estado ?? "por grabar");
        // only what has no newer edit still pending takes the server's value; the rest is already on its way
        const answered = decisionsOf(saved);
        const ownKeys = decisionKeysOf(edit);
        const hasNewerEdit = (key: (typeof DECISION_KEYS)[number]) =>
          pendingDecisions.current[key] - (ownKeys.includes(key) ? 1 : 0) > 0;
        setDecisions((current) => ({
          intencion: hasNewerEdit("intencion") ? current.intencion : answered.intencion,
          forma: hasNewerEdit("forma") ? current.forma : answered.forma,
          pedido: hasNewerEdit("pedido") ? current.pedido : answered.pedido,
        }));
        onSaved(saved);
        report?.(true);
      } catch (saveError) {
        report?.(false);
        if (saveError instanceof ApiError && saveError.status === 409) {
          notify.info(
            "Mientras editabas, el guion cambió (lo guardó Claude u otra pestaña). Te muestro la versión de ahora: volvé a hacer tu cambio.",
            CONFLICT_TOAST_MS,
          );
          await onConflict();
        } else {
          console.error(`preproduction:save no se pudo guardar el guion ${script.id}`, saveError);
          notify.error(`No se pudo guardar: ${messageForPerson(saveError)}`);
        }
      }
      for (const key of decisionKeysOf(edit)) pendingDecisions.current[key] -= 1;
    });
    return state.queue;
  }

  /** Corrects the intention, the format or the request: shown right away, saved like any other edit. */
  function changeDecisions(edit: ScriptDecisionEdit): void {
    setDecisions((current) => ({ ...current, ...edit }));
    for (const key of decisionKeysOf(edit)) pendingDecisions.current[key] += 1;
    void save(edit);
  }

  function saveTexts(): Promise<void> {
    clearTimeout(autosave.current.textsTimer);
    const key = textsKey();
    if (key === autosave.current.lastTexts) return saving.current.queue;
    autosave.current.lastTexts = key;
    const texts = currentTexts();
    return save({ gancho: texts.hook, partes: texts.parts, cierre: texts.closing });
  }

  function saveVariants(
    rows: readonly VariantRow[] = variants,
    together: ScriptEdit = {},
    report?: (saved: boolean) => void,
  ): Promise<void> {
    clearTimeout(autosave.current.variantsTimer);
    const key = variantsKey(rows);
    if (key === autosave.current.lastVariants) return saving.current.queue;
    autosave.current.lastVariants = key;
    const filled = readVariants(rows).filter((variant) => variant.dice);
    return save(
      {
        ...together,
        // what Claude saved with each one goes back as it was: its card, its angle and how to record it
        variantes: filled.map((variant) => ({
          dice: variant.dice ?? "",
          ...(variant.placa ? { placa: variant.placa } : {}),
          ...(variant.angulo ? { angulo: variant.angulo } : {}),
          ...(variant.tomas?.length ? { tomas: variant.tomas } : {}),
        })),
      },
      report,
    );
  }

  function onLineInput(): void {
    refreshMeter();
    clearTimeout(autosave.current.textsTimer);
    autosave.current.textsTimer = setTimeout(() => void saveTexts(), AUTOSAVE_DELAY_MS);
  }
  /**
   * The plan after the extra hooks that have text changed to `rows` (null when its hook does not move). It also takes
   * the new list of hooks as the one the numbers refer to.
   */
  function planFollowing(keysAfter: number[]): RecordingPlan | null {
    const plan = recordingPlan.current();
    const moved = followHook(plan.gancho, hookKeys.current, keysAfter);
    hookKeys.current = keysAfter;
    return moved === plan.gancho ? null : { ...plan, gancho: moved };
  }

  /** Saves the extra hooks together with the plan whose recommended hook moved with them (the same change). */
  function saveVariantsWithPlan(rows: readonly VariantRow[], moved: RecordingPlan | null): void {
    if (!moved) {
      void saveVariants(rows);
      return;
    }
    recordingPlan.adopt(moved);
    void saveVariants(rows, { para_grabar: moved }, (saved) => {
      if (saved) recordingPlan.markSaved(moved);
    });
  }

  const keysWithText = (rows: readonly VariantRow[]) =>
    rows.filter((row) => textOf(lines.current.variants.get(row.key))).map((row) => row.key);

  function onVariantInput(): void {
    refreshMeter();
    clearTimeout(autosave.current.variantsTimer);
    const moved = planFollowing(keysWithText(variants));
    if (moved) {
      // a hook was emptied or filled in the middle: the numbers moved, so the hooks and the plan go out together now
      saveVariantsWithPlan(variants, moved);
      return;
    }
    autosave.current.variantsTimer = setTimeout(() => void saveVariants(), AUTOSAVE_DELAY_MS);
  }

  function addVariant(): void {
    const kept = readVariants().filter((variant) => variant.dice);
    if (kept.length >= MAX_EXTRA_HOOKS) return;
    const keptRows = kept.map(variantRow);
    hookKeys.current = keptRows.map((row) => row.key);
    const rows = [...keptRows, variantRow({ dice: "" })];
    flushSync(() => setVariants(rows));
    refreshMeter(rows);
    const last = rows.at(-1);
    if (last) lines.current.variants.get(last.key)?.focus();
  }

  function removeVariant(key: number): void {
    const remainingRows = variants.filter((row) => row.key !== key);
    // the recommendation follows its hook (the hooks after the removed one move up a number); an empty row has none
    const moved = planFollowing(keysWithText(remainingRows));
    const rows = readVariants(remainingRows).map(variantRow);
    hookKeys.current = rows.filter((row) => row.saved.dice).map((row) => row.key);
    flushSync(() => setVariants(rows));
    refreshMeter(rows);
    saveVariantsWithPlan(rows, moved);
  }

  function chooseClosing(index: number): void {
    const others = [...closings.others];
    const picked = others[index];
    if (!picked) return;
    const chosenNow = textOf(lines.current.closing);
    if (chosenNow) others[index] = chosenNow;
    else others.splice(index, 1);
    flushSync(() => setClosings({ chosen: picked, others, key: closings.key + 1 }));
    refreshMeter();
    autosave.current.lastTexts = textsKey();
    void save({ cierre: picked, cierres_extra: others });
    notify.info(`Listo: esa opción quedó como ${closing.phrase}.`);
  }

  async function copyScript(): Promise<void> {
    const { text, hooks } = scriptTextToCopy({
      title,
      hook: plainOf(lines.current.hook),
      extraHooks: variants.map((row) => plainOf(lines.current.variants.get(row.key))),
      lines: partHtml.map((_, index) => plainOf(lines.current.parts[index])),
      closing: plainOf(lines.current.closing),
    });
    if (!(await copyText(text))) {
      notify.error("No se pudo copiar el guion: el navegador no dejó usar el portapapeles. Probá de nuevo.");
      return;
    }
    notify.info(hooks > 1 ? `Copiado: ${hooks} ganchos + guion` : "Copiado: pegalo donde quieras.");
  }

  async function openReading(): Promise<void> {
    await Promise.all([saveTexts(), saveVariants()]);
    const texts = currentTexts();
    onReadingChange(true);
    setReading({
      title,
      hooks: [texts.hook, ...readVariants().map((variant) => variant.dice ?? "")].filter(Boolean),
      lines: texts.parts,
      closing: texts.closing,
      closingName: closing.name,
    });
  }

  function closeReading(): void {
    setReading(null);
    onReadingChange(false);
  }

  /** The lines for «Movimiento de cámara», with the texts as they are on screen now. */
  function cameraLines(): CameraLine[] {
    const texts = currentTexts();
    return [
      { key: "hook", label: "Gancho", text: texts.hook, shots: hookShots },
      ...variants.map((row, index) => ({
        key: `variant-${row.key}`,
        label: `Gancho ${index + 2}`,
        text: textOf(lines.current.variants.get(row.key)),
        shots: row.saved.tomas ?? [],
      })),
      ...script.partes.map((part, index) => ({
        key: `line-${index}`,
        label: `Línea ${index + 1}`,
        text: texts.parts[index] ?? "",
        shots: part.tomas ?? [],
      })),
      { key: "closing", label: closing.name, text: texts.closing, shots: closingShots },
    ];
  }

  function openCamera(start: string, shot: number): void {
    onReadingChange(true);
    setCamera({ lines: cameraLines(), start, shot });
  }

  function closeCamera(): void {
    setCamera(null);
    onReadingChange(false);
  }

  async function markRecordedFromReading(): Promise<boolean> {
    await save({ estado: "grabado" });
    return saving.current.estado === "grabado";
  }

  function openScale(): void {
    if (projectId) {
      void navigate({ to: "/scale", search: { p: projectId } });
      return;
    }
    const scriptLines = [
      lines.current.hook,
      ...partHtml.map((_, index) => lines.current.parts[index]),
      lines.current.closing,
    ]
      .map(plainOf)
      .filter(Boolean);
    const hooks = readVariants()
      .map((variant) => plainTextOf(variant.dice))
      .filter(Boolean);
    projectDialogs.openProject({
      origin: "guiones",
      script: { id: script.id, title, lines: scriptLines, hooks },
    });
  }

  // On mount: the meter measures what is on screen, and what is on screen is what is saved (opening sends nothing).
  const onMount = useEffectEvent(() => {
    refreshMeter();
    autosave.current.lastTexts = textsKey();
    autosave.current.lastVariants = variantsKey();
  });
  // only once: each version of the script mounts its own editor
  useEffect(() => {
    onMount();
    const timers = autosave.current;
    return () => {
      clearTimeout(timers.textsTimer);
      clearTimeout(timers.variantsTimer);
    };
  }, []);

  const requestedSeconds = script.segundos || FALLBACK_REQUESTED_SECONDS;
  const measure = measureScript(lineTexts, wordsPerSecond, requestedSeconds);
  const startOf = (line: number) => formatMinutesSeconds(measure.starts[line] ?? 0);
  const recorded = status === "grabado";
  const allVariantsFilled = variantFilled.every(Boolean);
  const variantsNote =
    variants.length >= MAX_EXTRA_HOOKS
      ? allVariantsFilled
        ? "Tenés 3 ganchos: publicá los 3 en Trial Reels y el que más enganche pasalo a tu perfil."
        : "Escribí el gancho nuevo arriba, o quitalo con la ×."
      : variants.length
        ? "Uno más y tenés 3 para Trial Reels."
        : "Para Trial Reels: grabá 3 ganchos y publicá un video con cada uno. El que más enganche va a tu perfil.";

  return (
    <section className="mt-8 sm:mt-11" id={SCRIPT_SECTION_ID} aria-label="Guion abierto">
      <h2
        className={cn("font-serif text-[28px] leading-[1.1] [overflow-wrap:anywhere]", KEY_WORDS)}
        dangerouslySetInnerHTML={{ __html: scriptHtml(script.titulo) || "Tu guion" }}
      />
      <ScriptDecisions decisions={decisions} online={online} onChange={changeDecisions} />
      {script.idea ? (
        <button
          type="button"
          className="mt-2.5 line-clamp-2 w-full cursor-pointer bg-transparent p-0 text-left text-sm leading-normal text-muted-foreground [-webkit-box-orient:vertical] hover:text-foreground"
          title="Tocá para cambiar la idea y escribir otro guion"
          onClick={() => onUseIdea(script.idea ?? "")}
        >
          Tu idea: {script.idea.replace(/\s+/g, " ")}
        </button>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3.5">
        <b className="text-sm font-medium text-muted-foreground">
          {measure.words} palabras · dura ≈ {formatMinutesSeconds(measure.seconds)} a tu ritmo · pediste{" "}
          {requestedSeconds} s
        </b>
        <ProgressBar
          value={(measure.seconds / requestedSeconds) * 100}
          label="Cuánto dura respecto de lo que pediste"
          className={cn(
            "min-w-[180px] flex-1",
            measure.close
              ? "[&>[data-slot=progress-indicator]]:bg-success"
              : "[&>[data-slot=progress-indicator]]:bg-warning",
          )}
        />
      </div>
      <RecordingPlanSection
        plan={recordingPlan.plan}
        hookTexts={[
          lineTexts.length ? plainTextOf(lineTexts[0]) : plainTextOf(hookHtml),
          ...variantTexts.filter(Boolean),
        ]}
        online={online}
        onChange={recordingPlan.change}
        onCommit={recordingPlan.flush}
        onAskClaude={() => askClaude(planRequest(script.id, script.titulo))}
      />
      <ol className="mt-4 list-none border-t border-border p-0" aria-label="Tu guion">
        <li className={cn(LINE_GRID, "pt-3 pb-1 sm:pt-3")}>
          <LineTime start={startOf(0)} label={variants.length ? "G1 · Trial Reel" : "Gancho"} />
          <div className="min-w-0">
            <EditableLine
              label="Gancho"
              html={hookHtml}
              className="font-medium"
              lineRef={(element) => {
                lines.current.hook = element;
              }}
              onInput={onLineInput}
              onLeave={() => void saveTexts()}
            />
            <PhraseShots phraseName="el gancho" shots={hookShots} onOpen={(shot) => openCamera("hook", shot)} />
          </div>
        </li>
        <li className="border-b border-border pb-3.5">
          {variants.map((row, index) => {
            // the number a hook is saved with: its place among the hooks that have text (an empty row takes none)
            const empty = variantFilled[index] === false;
            const number = empty ? index + 2 : variantFilled.slice(0, index).filter(Boolean).length + 2;
            return (
              <div key={row.key} className={cn(OPTION_GRID, "items-start pt-2.5 pb-1")}>
                <OptionLabel name={empty ? "Nuevo" : `G${number}`} detail="Trial Reel" />
                <div className="min-w-0">
                  <EditableLine
                    label={`Gancho ${number}`}
                    html={row.initial}
                    placeholder="Escribí otra forma de arrancar el video…"
                    className="font-medium"
                    lineRef={(element) => {
                      if (element) lines.current.variants.set(row.key, element);
                      else lines.current.variants.delete(row.key);
                    }}
                    onInput={onVariantInput}
                    onLeave={() => void saveVariants()}
                  />
                  <PhraseShots
                    phraseName={`el gancho ${number}`}
                    shots={row.saved.tomas ?? []}
                    onOpen={(shot) => openCamera(`variant-${row.key}`, shot)}
                  />
                </div>
                <IconButton
                  label={`Quitar el gancho ${number}`}
                  icon={<X />}
                  size="icon-sm"
                  className="ml-auto"
                  onClick={() => removeVariant(row.key)}
                />
              </div>
            );
          })}
          <div className={cn("flex flex-wrap items-center gap-2.5 pt-2 sm:gap-2", UNDER_FIRST_COLUMN)}>
            {variants.length < MAX_EXTRA_HOOKS ? (
              <>
                <Button variant="outline" size="sm" onClick={addVariant}>
                  + Gancho extra
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  title="Copia el pedido para el chat de Claude"
                  onClick={() => askClaude(extraHookRequest(script.titulo))}
                >
                  <SparklesIcon />
                  Con Claude
                </Button>
              </>
            ) : null}
            <span className="text-[13px] leading-snug text-muted-foreground">{variantsNote}</span>
          </div>
        </li>
        {partHtml.map((html, index) => (
          <li key={index} className={cn(LINE_GRID, "border-b border-border py-3.5 sm:py-3")}>
            <LineTime start={startOf(index + 1)} />
            <div className="min-w-0">
              <EditableLine
                label={`Línea ${index + 1}`}
                html={html}
                lineRef={(element) => {
                  lines.current.parts[index] = element;
                }}
                onInput={onLineInput}
                onLeave={() => void saveTexts()}
              />
              <PhraseShots
                phraseName={`la línea ${index + 1}`}
                shots={script.partes[index]?.tomas ?? []}
                onOpen={(shot) => openCamera(`line-${index}`, shot)}
              />
            </div>
          </li>
        ))}
        <li key={closings.key} className={cn(LINE_GRID, "border-b border-border py-3.5 sm:py-3")}>
          <LineTime
            start={startOf(partHtml.length + 1)}
            label={closings.others.length ? `${closing.name} · elegida` : closing.name}
          />
          <div className="min-w-0">
            <EditableLine
              label={closing.name}
              html={closings.chosen}
              placeholder={closing.placeholder}
              className="font-medium"
              lineRef={(element) => {
                lines.current.closing = element;
              }}
              onInput={onLineInput}
              onLeave={() => void saveTexts()}
            />
            <PhraseShots
              phraseName={closing.phrase}
              shots={closingShots}
              onOpen={(shot) => openCamera("closing", shot)}
            />
          </div>
        </li>
        {closings.others.length ? (
          <li className="border-b border-border pb-3">
            {closings.others.map((other, index) => (
              <div key={`${closings.key}-${index}`} className={cn(OPTION_GRID, "items-center pt-2 pb-0.5")}>
                <OptionLabel name={`${closing.name.charAt(0)}${index + 2}`} detail="Opción" className="pt-0" />
                <p
                  className={cn(
                    "m-0 text-base leading-[1.45] text-muted-foreground [overflow-wrap:anywhere]",
                    KEY_WORDS,
                  )}
                  dangerouslySetInnerHTML={{ __html: scriptHtml(other) }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  title={`Usar esta como ${closing.phrase}`}
                  onClick={() => chooseClosing(index)}
                >
                  Elegir
                </Button>
              </div>
            ))}
            <span className={cn("mt-2 block text-[12.5px] leading-snug text-muted-foreground", UNDER_FIRST_COLUMN)}>
              Elegí {closing.phrase} que más te guste: la elegida es la que se copia y se lee mientras grabás.
            </span>
          </li>
        ) : null}
      </ol>
      {promisesResources(decisions.pedido.tipo, shareResources.resources) ? (
        <ShareResourcesSection
          scriptId={script.id}
          request={decisions.pedido}
          resources={shareResources.resources}
          online={online}
          uploading={shareResources.uploading}
          onMessageChange={shareResources.setMessage}
          onQuestionChange={shareResources.setQuestion}
          onCommitTexts={shareResources.flushTexts}
          onCopy={(text, what) => void shareResources.copy(text, what)}
          onPickFiles={(files) => void shareResources.addFiles(files)}
          onRemoveFile={(fileId) => void shareResources.removeFile(fileId)}
          onAskClaude={() => askClaude(resourceRequest(script.id, script.titulo, decisions.pedido))}
        />
      ) : null}
      <ScriptStoriesSection
        scriptId={script.id}
        scriptTitle={script.titulo ?? ""}
        online={online}
        onAskClaude={askClaude}
      />
      <div className="mt-[22px] grid grid-cols-2 gap-2.5 sm:mt-[18px] sm:flex sm:flex-wrap sm:gap-2">
        <Button variant="default" size="lg" className={ACTION} onClick={() => void copyScript()}>
          Copiar guion
        </Button>
        <Button
          variant="outline"
          size="lg"
          className={ACTION}
          disabled={!online}
          onClick={() =>
            onAnotherVersion(
              anotherVersionRequest(script.titulo, script.segundos || FALLBACK_VERSION_SECONDS, {
                intencion: decisions.intencion,
                forma: decisions.forma,
                pedido: decisions.pedido.tipo,
              }),
            )
          }
        >
          Otra versión
        </Button>
        <Button
          variant={recorded ? "secondary" : "outline"}
          size="lg"
          className={cn(ACTION, recorded && "group/recorded relative inline-grid place-items-center")}
          disabled={!online}
          title={recorded ? "Tocá para dejarlo otra vez como «por grabar»" : undefined}
          aria-label={recorded ? "✓ Ya lo grabaste" : "Ya lo grabé"}
          onClick={() => void save({ estado: recorded ? "por grabar" : "grabado" })}
        >
          {recorded ? (
            <>
              <span className="[grid-area:1/1] transition-opacity [@media(hover:hover)]:group-hover/recorded:opacity-0 [@media(hover:hover)]:group-focus-visible/recorded:opacity-0">
                ✓ Ya lo grabaste
              </span>
              <span
                className="opacity-0 transition-opacity [grid-area:1/1] [@media(hover:hover)]:group-hover/recorded:opacity-100 [@media(hover:hover)]:group-focus-visible/recorded:opacity-100"
                aria-hidden="true"
              >
                ¿Volver a grabar?
              </span>
            </>
          ) : (
            "Ya lo grabé"
          )}
        </Button>
        <Button
          variant="default"
          size="lg"
          className={ACTION}
          title="La compu te dice cada frase y te avisa cuando la dijiste completa"
          onClick={() => void openReading()}
        >
          <MicrophoneIcon />
          Leer mientras grabo
        </Button>
        <Button
          variant={recorded || projectId ? "default" : "outline"}
          size="lg"
          className={ACTION}
          title={
            projectId
              ? "Este guion ya tiene su proyecto en Contenido a escala"
              : "Cargá lo que grabaste y Claude lo corta en muchos videos"
          }
          onClick={openScale}
        >
          <ScaleIcon className="size-4" />
          <span>{projectId ? "Abrir en Contenido a escala" : "Editar a escala"}</span>
        </Button>
      </div>
      <p className="mt-4 text-[13px] leading-snug text-muted-foreground">
        Tocá cualquier línea para cambiarla: se guarda sola.
      </p>
      {reading ? (
        <ReadingMode
          script={reading}
          recorded={recorded}
          onMarkRecorded={markRecordedFromReading}
          onClose={closeReading}
        />
      ) : null}
      {camera ? (
        <CameraViewer
          title={title}
          lines={camera.lines}
          wordsPerSecond={script.ritmo || wordsPerSecond}
          startLine={camera.start}
          startShot={camera.shot}
          onClose={closeCamera}
        />
      ) : null}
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
