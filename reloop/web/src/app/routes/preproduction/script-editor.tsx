/**
 * The open script, with nothing before its lines but what is done with it: the title, how long each version takes at
 * the person's rate, the actions (`script-actions.tsx`) and tabs for the lines and their related sections
 * (`script-panels.tsx`: «Para grabar», what is shared, its stories, the idea and the request). Then the script: the
 * hook, the body and the closing, ready to say. The other hooks (up to 2, for Trial Reels) and the other closings Claude
 * proposed are folded under theirs. At the right of each phrase with shots, a camera opens how to record it
 * («Movimiento de cámara»).
 *
 * Every line is edited in place and saves by itself; the saves go in a queue and each one sends the version it had, so if
 * Claude (or another tab) saved in between the server answers 409 and the page shows that version instead of
 * overwriting it.
 *
 * The lines are `contenteditable`: their HTML is set once when the line mounts (the page mounts a new editor for each
 * version that comes from the server, with a new `key`) and read back from the DOM, so the caret never jumps while the
 * person types. A folded hook stays in the page for the same reason. What is unfolded lives in the page, so a new version
 * does not close it.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cn } from "cn";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Lightbulb, Plus, X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import type { Script, ScriptEdit, ScriptStatus, ScriptVariant } from "../../api/queries/scripts.ts";
import { storiesOfScriptQuery } from "../../api/queries/stories.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { DeliveryNote, DeliveryToggle, useDeliveryNotes } from "../../components/delivery-notes.tsx";
import { useProjectDialogs } from "../../components/project-dialogs.tsx";
import { copyText } from "../../lib/share.ts";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import type { CameraLine } from "./camera/camera-steps.ts";
import { CameraViewer } from "./camera/camera-viewer.tsx";
import { AUTOSAVE_DELAY_MS, FREE_DURATION, MAX_EXTRA_HOOKS } from "./preproduction-constants.ts";
import { SparklesIcon } from "./preproduction-icons.tsx";
import { ReadingMode, type ReadingScript } from "./reading/reading-mode.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { useClaudeRequest } from "../production/use-claude-request.tsx";
import { RelatedPieces } from "../production/related-pieces.tsx";
import { ScriptActions } from "./script-actions.tsx";
import { isShortText } from "../../../server/storage/short-text.ts";
import { CopyableText } from "./copyable-text.tsx";
import { usePostDescription } from "./use-post-description.ts";
import { ReadingTime, ScriptDurations } from "./script-durations.tsx";
import { ScriptDecisions, type ScriptDecisionEdit, type ScriptDecisionValues } from "./script-decisions.tsx";
import type { RecordingPlan } from "../../api/queries/scripts.ts";
import { RecordingPlanSection } from "./recording-plan-section.tsx";
import { followHook, planOf, planRequest, promisesResources, resourceRequest, resourcesOf } from "./recording-model.ts";
import {
  EditableLine,
  KEY_WORDS,
  LINE_GRID,
  LineTime,
  PHRASE_TEXT,
  PhraseLabel,
  PhraseWithCamera,
  UNDER_FIRST_COLUMN,
} from "./script-lines.tsx";
import { scriptPanelIds } from "./script-panel-model.ts";
import { ScriptTabs } from "./script-panels.tsx";
import { scriptHash, type ScriptUnfolded } from "./script-view.ts";
import { ScriptStoriesSection } from "./script-stories-section.tsx";
import { ShareResourcesSection } from "./share-resources-section.tsx";
import { useRecordingPlan } from "./use-recording-plan.ts";
import { useShareResources } from "./use-share-resources.ts";
import { closingTexts } from "./script-intent-model.ts";
import {
  anotherVersionRequest,
  extraHookRequest,
  formatMinutesSeconds,
  measureVersions,
  plainTextOf,
  scriptHtml,
  scriptTextToCopy,
  storedTextOf,
} from "./script-text.ts";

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
  /** Whether something on screen was not taken by Reloop (the page does not refresh the script over it). */
  onUnsavedChange: (unsaved: boolean) => void;
  /** «Borrar guion». */
  onDelete: () => void;
  /** The selected tab or the visibility of the extra hooks or closings changed. */
  onUnfold: (change: Partial<ScriptUnfolded>) => void;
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

/** The fields an edit saves; the texts and the files of «Recursos para compartir» save on their own. */
const savedFieldsOf = (edit: ScriptEdit): string[] => [
  ...Object.keys(edit).filter((field) => field !== "recursos"),
  ...Object.keys(edit.recursos ?? {}).map((field) => `recursos.${field}`),
];

/** What goes back by itself to what is saved when its save fails: nothing of it stays on screen without saving. */
const ROLLED_BACK_FIELDS: readonly string[] = ["estado", "recursos.archivos"];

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
/**
 * The editor of one version of one script.
 *
 * @param props the script, the person's rate, whether Reloop is on, its Contenido a escala project (if any), what
 *   is unfolded around its lines and the page's {@link ScriptEditorEvents}.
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
  onUnsavedChange,
  onDelete,
  unfolded,
  onUnfold,
}: {
  script: Script;
  wordsPerSecond: number;
  online: boolean;
  projectId: string | null;
  unfolded: ScriptUnfolded;
} & ScriptEditorEvents) {
  const api = useApi();
  const projectDialogs = useProjectDialogs();
  const navigate = useNavigate();
  // What the save queue reads right away (the version it sends); the status the page shows is state.
  /** How many saves of each decision were asked for and have not answered yet: a newer choice still in flight wins over any answer. */
  const pendingDecisions = useRef({ intencion: 0, forma: 0, pedido: 0 });
  const saving = useRef({ editado: script.editado, estado: script.estado, queue: Promise.resolve(), failures: 0 });
  /** The fields whose last save Reloop did not take, with the notice that says why: what is on screen is all there is. */
  const refusedFields = useRef(new Map<string, string | number>());
  /** Takes off the notice of these fields (unless it is also about another one that is still not saved). */
  function settleFields(fields: readonly string[]): void {
    const refused = refusedFields.current;
    for (const field of fields) {
      const noticeId = refused.get(field);
      refused.delete(field);
      if (noticeId !== undefined && ![...refused.values()].includes(noticeId)) notify.dismiss(noticeId);
    }
    onUnsavedChange(refused.size > 0);
  }
  useLeaveGuard({
    settled: () => saving.current.queue,
    hasUnsavedWork: () => refusedFields.current.size > 0,
  });
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [failuresBeforeRecording, setFailuresBeforeRecording] = useState<number | null>(null);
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
  const stories = useQuery(storiesOfScriptQuery(api, script.id));
  const askedStories = useClaudeRequest({
    kind: "stories",
    resource: `script:${script.id}`,
    onSaved: () => void stories.refetch(),
  });
  const [reading, setReading] = useState<ReadingScript | null>(null);
  /** «Movimiento de cámara» open: the lines as they were on screen and the phrase and shot it opened on. */
  const [camera, setCamera] = useState<{ lines: CameraLine[]; start: string } | null>(null);

  const recordingPlan = useRecordingPlan(planOf(script), save);
  const shareResources = useShareResources(script.id, resourcesOf(script), save);

  const postDescription = usePostDescription(script.descripcion ?? "", save);
  // it stays in the page once the script has one, also while the person empties it to write another
  const [hadDescription] = useState(!!script.descripcion);

  const [deliveryShown, setDeliveryShown] = useDeliveryNotes();
  const chosenHook = script.ganchos[script.elegido ?? 0];
  const hasDeliveryNotes =
    !!script.cierre_como_decirlo ||
    [chosenHook, ...script.partes, ...variants.map((row) => row.saved)].some((phrase) => phrase?.como_decirlo);
  const hookHtml = chosenHook?.dice ?? "";
  const hookShots = chosenHook?.tomas ?? [];
  const closingShots = script.cierre_tomas ?? [];
  const partHtml = script.partes.map((part) => part.texto ?? "");
  const [lineTexts, setLineTexts] = useState(() => ({ hook: hookHtml, parts: partHtml, closing: closings.chosen }));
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
    setLineTexts(currentTexts());
    setVariantTexts(rows.map((row) => plainOf(lines.current.variants.get(row.key))));
  }

  /**
   * Queues a save; each one waits for the previous and sends the version it had.
   * The field uses `report` to keep its draft available for retry after a failed save or a 409.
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
        settleFields(savedFieldsOf(edit));
        const hasNewerEdit = (key: (typeof DECISION_KEYS)[number]) =>
          refusedFields.current.has(key) || pendingDecisions.current[key] - (ownKeys.includes(key) ? 1 : 0) > 0;
        setDecisions((current) => ({
          intencion: hasNewerEdit("intencion") ? current.intencion : answered.intencion,
          forma: hasNewerEdit("forma") ? current.forma : answered.forma,
          pedido: hasNewerEdit("pedido") ? current.pedido : answered.pedido,
        }));
        onSaved(saved);
        report?.(true);
      } catch (saveError) {
        state.failures += 1;
        report?.(false);
        const fields = savedFieldsOf(edit);
        settleFields(fields);
        if (saveError instanceof ApiError && saveError.status === 409) {
          // the version of now replaces everything on screen
          settleFields([...refusedFields.current.keys()]);
          notify.info(
            "Mientras editabas, el guion cambió (lo guardó Claude u otra pestaña). Te muestro la versión de ahora: volvé a hacer tu cambio.",
            CONFLICT_TOAST_MS,
          );
          await onConflict();
        } else {
          console.error(`preproduction:save no se pudo guardar el guion ${script.id}`, saveError);
          const keptFields = fields.filter((field) => !ROLLED_BACK_FIELDS.includes(field));
          const kept = keptFields.length ? " Lo que escribiste sigue acá sin guardar." : "";
          const noticeId = notify.error(`No se pudo guardar: ${reasonForPerson(saveError)}.${kept}`);
          for (const field of keptFields) refusedFields.current.set(field, noticeId);
          onUnsavedChange(refusedFields.current.size > 0);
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
    return save({ gancho: texts.hook, partes: texts.parts, cierre: texts.closing }, (saved) => {
      if (!saved && autosave.current.lastTexts === key) autosave.current.lastTexts = "";
    });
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
        // what Claude saved with each one goes back as it was: its card, its angle, how to record it and how to say it
        variantes: filled.map((variant) => ({
          dice: variant.dice ?? "",
          ...(variant.placa ? { placa: variant.placa } : {}),
          ...(variant.angulo ? { angulo: variant.angulo } : {}),
          ...(variant.tomas?.length ? { tomas: variant.tomas } : {}),
          ...(variant.como_decirlo ? { como_decirlo: variant.como_decirlo } : {}),
        })),
      },
      (saved) => {
        if (!saved && autosave.current.lastVariants === key) autosave.current.lastVariants = "";
        report?.(saved);
      },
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

  async function copyDescription(): Promise<void> {
    if (await copyText(postDescription.text)) notify.info("Copiado: pegalo en la descripción al publicar.");
    else notify.error("No se pudo copiar la descripción: el navegador no dejó usar el portapapeles. Probá de nuevo.");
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

  // Read the latest rows, including variants added during another save, before leaving the editor.
  const flushForRecording = useEffectEvent(() => {
    void saveTexts();
    void saveVariants();
    recordingPlan.flush();
    shareResources.flushTexts();
    postDescription.flush();
    return saving.current.queue;
  });

  useEffect(() => {
    if (failuresBeforeRecording === null) return;
    let cancelled = false;

    async function openWhenSaved() {
      let pending = flushForRecording();
      while (true) {
        await pending;
        if (cancelled || !lines.current.hook?.isConnected) return;
        if (saving.current.failures !== failuresBeforeRecording) {
          setFailuresBeforeRecording(null);
          return;
        }
        const latest = flushForRecording();
        if (latest === pending) {
          setFailuresBeforeRecording(null);
          void navigate({ to: "/preproduction", search: { record: 1 }, hash: scriptHash(script.id) });
          return;
        }
        pending = latest;
      }
    }

    void openWhenSaved();
    return () => {
      cancelled = true;
    };
  }, [failuresBeforeRecording, navigate, script.id]);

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

  function openCamera(start: string): void {
    onReadingChange(true);
    setCamera({ lines: cameraLines(), start });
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

  const requestedSeconds = script.segundos ?? FREE_DURATION;
  const versions = measureVersions(
    [lineTexts.hook, ...variantTexts],
    [...lineTexts.parts, lineTexts.closing],
    wordsPerSecond,
    requestedSeconds,
  );
  const [measure] = versions;
  const shortText = isShortText(decisions.forma);
  const showsDescription = shortText || hadDescription || !!postDescription.text;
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

  const extraHooksLabel =
    variants.length > 1 ? `Otros ${variants.length} ganchos` : variants.length ? "Otro gancho" : "Sumar más ganchos";
  const otherClosingsLabel = closings.others.length > 1 ? `Otros ${closings.others.length} cierres` : "Otro cierre";
  const panels = scriptPanelIds(promisesResources(decisions.pedido.tipo, shareResources.resources));
  const missingResource = panels.includes("resources") && !shareResources.resources.archivos.length;

  return (
    <section id={SCRIPT_SECTION_ID} aria-label="Guion abierto">
      <h1
        className={cn("m-0 display-title text-3xl leading-[1.1] [overflow-wrap:anywhere] sm:text-4xl", KEY_WORDS)}
        dangerouslySetInnerHTML={{ __html: scriptHtml(script.titulo) || "Tu guion" }}
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
        <StatusBadge tone={recorded ? "approved" : "review"}>{recorded ? "Grabado" : "Por grabar"}</StatusBadge>
        {shortText ? (
          <ReadingTime phrases={[lineTexts.hook, ...lineTexts.parts, lineTexts.closing]} />
        ) : (
          <ScriptDurations versions={versions} requestedSeconds={requestedSeconds} />
        )}
      </div>
      <ScriptActions
        spoken={!shortText}
        recorded={recorded}
        hasProject={projectId !== null}
        online={online}
        onRead={() => void openReading()}
        onRecord={() => setFailuresBeforeRecording(saving.current.failures)}
        preparingRecording={failuresBeforeRecording !== null || shareResources.uploading}
        onCopy={() => void copyScript()}
        onToggleRecorded={() => void save({ estado: recorded ? "por grabar" : "grabado" })}
        onAnotherVersion={() =>
          onAnotherVersion(
            anotherVersionRequest(script.titulo, requestedSeconds, {
              intencion: decisions.intencion,
              forma: decisions.forma,
              pedido: decisions.pedido.tipo,
            }),
          )
        }
        onScale={openScale}
        onDelete={onDelete}
        onRelated={hasLocalWorkspace() ? () => setRelatedOpen(true) : undefined}
      />
      {relatedOpen ? (
        <RelatedPieces resource={"script:" + script.id} lite={false} close={() => setRelatedOpen(false)} />
      ) : null}
      <ScriptTabs
        panels={panels}
        storyCount={stories.data?.length ?? null}
        missingResource={missingResource}
        open={unfolded.panel}
        onChange={(panel) => onUnfold({ panel })}
        content={{
          recording: (
            <RecordingPlanSection
              plan={recordingPlan.plan}
              hookTexts={[plainTextOf(lineTexts.hook), ...variantTexts.filter(Boolean)]}
              online={online}
              onChange={recordingPlan.change}
              onCommit={recordingPlan.flush}
              onAskClaude={() => askClaude(planRequest(script.id, script.titulo))}
            />
          ),
          resources: (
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
          ),
          stories: (
            <ScriptStoriesSection
              claude={askedStories}
              scriptId={script.id}
              scriptTitle={script.titulo ?? ""}
              stories={stories}
              online={online}
            />
          ),
          settings: (
            <>
              <ScriptDecisions decisions={decisions} online={online} onChange={changeDecisions} />
              {script.idea ? (
                <div className="mt-6">
                  <h3 className="m-0 text-sm font-medium">Tu idea</h3>
                  <p className="mt-1.5 mb-3 text-[15px] leading-normal whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                    {script.idea}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => onUseIdea(script.idea ?? "")}>
                    <Lightbulb aria-hidden="true" />
                    Escribir otro guion con esta idea
                  </Button>
                </div>
              ) : null}
            </>
          ),
        }}
      >
        {hasDeliveryNotes ? (
          <div className="mt-3 -mb-3 flex justify-end">
            <DeliveryToggle shown={deliveryShown} onChange={setDeliveryShown} />
          </div>
        ) : null}
        <ol className="m-0 mt-4 grid list-none gap-3.5 p-0" aria-label="Tu guion">
          <li className={LINE_GRID}>
            <LineTime start={startOf(0)} labeled />
            <div className="min-w-0">
              {versions.length > 1 ? (
                <PhraseLabel name="G1 · Trial Reel" detail="Tiempos de esta versión" />
              ) : (
                <PhraseLabel name="Gancho" />
              )}
              <PhraseWithCamera
                phraseName="el gancho"
                shotCount={hookShots.length}
                onOpenCamera={() => openCamera("hook")}
              >
                <EditableLine
                  label="Gancho"
                  html={hookHtml}
                  className="font-semibold"
                  lineRef={(element) => {
                    lines.current.hook = element;
                  }}
                  onInput={onLineInput}
                  onLeave={() => void saveTexts()}
                />
              </PhraseWithCamera>
              <DeliveryNote note={chosenHook?.como_decirlo} shown={deliveryShown} />
            </div>
          </li>
          <li className={cn("-mt-2", UNDER_FIRST_COLUMN)}>
            {/* kept in the page while folded: the hooks are read from the DOM to save, copy and read them */}
            <Collapsible
              label={extraHooksLabel}
              open={unfolded.hooks}
              onOpenChange={(hooks) => onUnfold({ hooks })}
              keepMounted
            >
              <div className="grid gap-3 pt-1 pb-3">
                {variants.map((row, index) => {
                  // the number a hook is saved with: its place among the hooks that have text (an empty row takes none)
                  const empty = variantFilled[index] === false;
                  const number = empty ? index + 2 : variantFilled.slice(0, index).filter(Boolean).length + 2;
                  return (
                    <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1">
                      <div className="min-w-0">
                        <PhraseLabel name={empty ? "Nuevo" : `G${number}`} detail="Trial Reel" />
                        <PhraseWithCamera
                          phraseName={`el gancho ${number}`}
                          shotCount={row.saved.tomas?.length ?? 0}
                          onOpenCamera={() => openCamera(`variant-${row.key}`)}
                        >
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
                        </PhraseWithCamera>
                        <DeliveryNote note={row.saved.como_decirlo} shown={deliveryShown} />
                      </div>
                      <IconButton
                        label={`Quitar el gancho ${number}`}
                        icon={<X />}
                        size="icon-sm"
                        className="mt-5"
                        onClick={() => removeVariant(row.key)}
                      />
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center gap-2">
                  {variants.length < MAX_EXTRA_HOOKS ? (
                    <>
                      <Button variant="outline" size="sm" onClick={addVariant}>
                        <Plus aria-hidden="true" />
                        Gancho extra
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => askClaude(extraHookRequest(script.titulo, requestedSeconds, decisions.forma))}
                      >
                        <SparklesIcon />
                        Pedirle otro a Claude
                      </Button>
                    </>
                  ) : null}
                  <span className="text-[13px] leading-snug text-muted-foreground">{variantsNote}</span>
                </div>
              </div>
            </Collapsible>
          </li>
          {partHtml.map((html, index) => (
            <li key={index} className={LINE_GRID}>
              <LineTime start={startOf(index + 1)} />
              <div className="min-w-0">
                <PhraseWithCamera
                  phraseName={`la línea ${index + 1}`}
                  shotCount={script.partes[index]?.tomas?.length ?? 0}
                  onOpenCamera={() => openCamera(`line-${index}`)}
                >
                  <EditableLine
                    label={`Línea ${index + 1}`}
                    html={html}
                    lineRef={(element) => {
                      lines.current.parts[index] = element;
                    }}
                    onInput={onLineInput}
                    onLeave={() => void saveTexts()}
                  />
                </PhraseWithCamera>
                <DeliveryNote note={script.partes[index]?.como_decirlo} shown={deliveryShown} />
              </div>
            </li>
          ))}
          {shortText && !closings.chosen && !lineTexts.closing ? null : (
            <li key={closings.key} className={LINE_GRID}>
              <LineTime start={startOf(partHtml.length + 1)} labeled />
              <div className="min-w-0">
                <PhraseLabel name={closing.name} />
                <PhraseWithCamera
                  phraseName={closing.phrase}
                  shotCount={closingShots.length}
                  onOpenCamera={() => openCamera("closing")}
                >
                  <EditableLine
                    label={closing.name}
                    html={closings.chosen}
                    placeholder={closing.placeholder}
                    className="font-semibold"
                    lineRef={(element) => {
                      lines.current.closing = element;
                    }}
                    onInput={onLineInput}
                    onLeave={() => void saveTexts()}
                  />
                </PhraseWithCamera>
                <DeliveryNote note={script.cierre_como_decirlo} shown={deliveryShown} />
              </div>
            </li>
          )}
          {closings.others.length ? (
            <li className={cn("-mt-2", UNDER_FIRST_COLUMN)}>
              <Collapsible
                label={otherClosingsLabel}
                open={unfolded.closings}
                onOpenChange={(open) => onUnfold({ closings: open })}
              >
                <div className="grid gap-3 pt-1">
                  {closings.others.map((other, index) => (
                    <div
                      key={`${closings.key}-${index}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3"
                    >
                      <p
                        className={cn("m-0 text-muted-foreground", PHRASE_TEXT, KEY_WORDS)}
                        dangerouslySetInnerHTML={{ __html: scriptHtml(other) }}
                      />
                      <Button variant="outline" size="sm" onClick={() => chooseClosing(index)}>
                        <Check aria-hidden="true" />
                        Elegir
                      </Button>
                    </div>
                  ))}
                  <span className="text-[13px] leading-snug text-muted-foreground">
                    Elegí {closing.phrase} que más te guste: la elegida es la que se copia y se lee mientras grabás.
                  </span>
                </div>
              </Collapsible>
            </li>
          ) : null}
        </ol>
        {showsDescription ? (
          <div className={cn("mt-7", UNDER_FIRST_COLUMN)}>
            <CopyableText
              label="Descripción de la publicación"
              copyLabel="Copiar descripción"
              placeholder="Lo que va escrito debajo del video. La primera línea es la que se ve sin abrirla."
              value={postDescription.text}
              online={online}
              onChange={postDescription.change}
              onCommit={postDescription.flush}
              onCopy={() => void copyDescription()}
            />
          </div>
        ) : null}
        <p className="mt-6 mb-10 text-[13px] leading-snug text-muted-foreground">
          Tocá cualquier línea para cambiarla: se guarda sola.
        </p>
      </ScriptTabs>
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
          onClose={closeCamera}
        />
      ) : null}
    </section>
  );
}
