/**
 * The open script, with its status, idea and live timings in a responsive aside.
 * The title and actions (`script-actions.tsx`) sit above the lines. The aside owns the tabs for the other sections
 * (`script-panels.tsx`: the post description, what is shared, the idea and the request). Then the script: the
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
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { cn } from "cn";
import { useNavigate } from "@tanstack/react-router";
import { Check, Lightbulb, Plus, X } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { alternateClosingNumber, closingReviewId, SCRIPT_STATE } from "../../../comun/script-review.ts";
import type { ScriptOptionMove } from "../../../server/storage/script-options.ts";
import { ScriptProposals } from "./script-proposals.tsx";
import { suggestedEdit, type Suggestion } from "./script-agent.ts";
import { OptionBlock, OptionLabel, useOptionOrder } from "./option-order.tsx";
import { ScriptAside } from "./script-overview.tsx";
import { PhraseReview, type ReviewTools } from "./phrase-review.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import type { Script, ScriptEdit, ScriptStatus, ScriptVariant } from "../../api/queries/scripts.ts";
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
import { CompareOpenings } from "./compare-openings.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { RelatedPieces } from "../production/related-pieces.tsx";
import { ScriptActions, ScriptVersions } from "./script-actions.tsx";
import { isShortText } from "../../../server/storage/short-text.ts";
import { CopyableText } from "./copyable-text.tsx";
import { usePostDescription } from "./use-post-description.ts";
import { ReadingTime, ScriptDurations } from "./script-durations.tsx";
import { InterestSummary } from "./interest-summary.tsx";
import { ScriptCuts } from "./script-cuts.tsx";
import { ScriptDecisions, type ScriptDecisionEdit, type ScriptDecisionValues } from "./script-decisions.tsx";
import { PassageNotes } from "./passage-notes.tsx";
import { fieldAt, type PassagePlace, type VersionAsk } from "./reading-notes.ts";
import { VersionVerdict } from "./version-verdict.tsx";
import { CHAT_FIELD_ATTRIBUTE, showWords } from "../../document-chat/selection-place.ts";
import { AskClaudeButton } from "./ask-claude-button.tsx";
import { descriptionRequest, promisesResources, resourceRequest } from "./recording-model.ts";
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
import { ShareResourcesSection } from "./share-resources-section.tsx";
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

const PHRASE_BODY =
  "min-w-0 @min-[34rem]/script:grid @min-[34rem]/script:grid-cols-[minmax(0,1fr)_auto] @min-[34rem]/script:items-start";

export const SCRIPT_SECTION_ID = "guion-abierto";
const CONFLICT_TOAST_MS = 9000;

/** What the editor tells the page. */
export interface ScriptEditorEvents {
  /** The server saved a change: the new version (to keep the cache and the list in step). */
  onSaved: (saved: Script) => void;
  /** The server answered 409: show the version it has now. */
  onConflict: () => Promise<void>;
  /** Revalidate with the server even when the page already shows a cached script. */
  verifyForReading: () => Promise<Script>;
  /** Saves the change through the API. */
  send: (id: string, edit: ScriptEdit & { editado_base: number | undefined }) => Promise<Script>;
  /** Asks Claude for something about this script; the page shows where it stands. */
  askClaude: (request: string) => void;
  askingClaude: boolean;
  /** «Tu idea: …»: puts the idea back in the composer. */
  onUseIdea: (idea: string) => void;
  /**
   * «Leer mientras grabo» or «Movimiento de cámara» opened or closed (the page does not refresh the script while one
   * of them is open: a new version would close it).
   */
  onReadingChange: (open: boolean) => void;
  /** Whether something on screen was not taken by Reloop (the page does not refresh the script over it). */
  onUnsavedChange: (unsaved: boolean) => void;
  /** Gives the page what waits for the saves already on their way. */
  settledRef: RefObject<(() => Promise<unknown>) | null>;
  /** Opens the versions, once everything on screen is saved. From a reading, on the version it read. */
  onVersions: (asked?: VersionAsk) => void;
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
const ROLLED_BACK_FIELDS: readonly string[] = ["estado", "recursos.archivos", "moveOption"];

// A failed autosave can leave different words or different hook and closing positions on the server.
const PHRASE_FIELDS = ["gancho", "partes", "cierre", "variantes", "cierres_extra"] as const;

const DECISION_KEYS = ["intencion", "forma", "pedido"] as const;

/** Which of the three decisions an edit carries. */
const decisionKeysOf = (edit: ScriptEdit): (typeof DECISION_KEYS)[number][] =>
  DECISION_KEYS.filter((key) => key in edit);

/** Decisions may still be open while drafting. */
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

/** The server confirms only the submitted words. Later keystrokes must still trigger autosave. */
function confirmedKeys(script: Script) {
  return {
    lastTexts: JSON.stringify({
      hook: storedTextOf(script.ganchos[0].dice),
      parts: script.partes.map((part) => storedTextOf(part.texto)),
      closing: storedTextOf(script.cierre ?? ""),
    }),
    lastVariants: JSON.stringify(script.variantes.map((variant) => storedTextOf(variant.dice))),
  };
}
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
  verifyForReading,
  askClaude,
  askingClaude,
  onUseIdea,
  onReadingChange,
  onUnsavedChange,
  onDelete,
  settledRef,
  onVersions,
  versionsLabel,
  unfolded,
  onUnfold,
}: {
  script: Script;
  wordsPerSecond: number;
  online: boolean;
  projectId: string | null;
  /** Which version it is («V6»), on the button that opens them. */
  versionsLabel: string;
  unfolded: ScriptUnfolded;
} & ScriptEditorEvents) {
  const projectDialogs = useProjectDialogs();
  const navigate = useNavigate();
  // What the save queue reads right away (the version it sends); the status the page shows is state.
  /** How many saves of each decision were asked for and have not answered yet: a newer choice still in flight wins over any answer. */
  const pendingDecisions = useRef({ intencion: 0, forma: 0, pedido: 0 });
  const saving = useRef({
    editado: script.editado,
    estado: script.estado,
    queue: Promise.resolve(),
    failures: 0,
    pending: 0,
  });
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
  useImperativeHandle(settledRef, () => () => saving.current.queue, []);
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [afterSave, setAfterSave] = useState<{
    action: "guide" | "description" | "read" | "versions";
    failures: number;
    asked?: VersionAsk;
  } | null>(null);
  const [status, setStatus] = useState<ScriptStatus>(script.estado ?? SCRIPT_STATE.ready);
  const [reviewed, setReviewed] = useState(script);
  const [changingStatus, setChangingStatus] = useState(false);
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
  const [shownPassage, setShownPassage] = useState<PassagePlace | null>(null);
  const passageJump = { place: shownPassage, arrived: () => setShownPassage(null) };
  function showPassage(place: PassagePlace, quote: string): void {
    if (place.at === "G" && (place.opening ?? 1) > 1) onUnfold({ hooks: true });
    if (place.at === "D") onUnfold({ details: true, panel: "description" });
    if (alternateClosingNumber(place.at) !== undefined) onUnfold({ closings: true });
    const field = fieldAt(place);
    if (field) showWords(SCRIPT_SECTION_ID, field, quote, { before: "", after: "" });
    setShownPassage(place);
  }
  const showVersion = (asked: VersionAsk) =>
    setAfterSave({ action: "versions", failures: saving.current.failures, asked });
  const [reading, setReading] = useState<ReadingScript | null>(null);
  /** «Movimiento de cámara» open: the lines as they were on screen and the phrase and shot it opened on. */
  const [camera, setCamera] = useState<{ lines: CameraLine[]; start: string } | null>(null);

  const shareResources = useShareResources(script.id, script.recursos, save);

  const postDescription = usePostDescription(script.descripcion, save);

  const [deliveryShown, setDeliveryShown] = useDeliveryNotes();
  const [moving, setMoving] = useState(false);
  const [opening, setOpening] = useState({ hook: script.ganchos[0], key: 0 });
  const chosenHook = opening.hook;
  const hasDeliveryNotes =
    !!script.cierre_como_decirlo ||
    [chosenHook, ...script.partes, ...variants.map((row) => row.saved)].some((phrase) => phrase?.como_decirlo);
  const hookHtml = chosenHook?.dice ?? "";
  const hookShots = chosenHook?.tomas ?? [];
  const closingShots = reviewed.cierre_tomas ?? [];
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
  function save(
    edit: ScriptEdit,
    report?: (saved: boolean, document?: Script, problem?: string) => void,
    expectedVersion?: number,
  ): Promise<void> {
    const state = saving.current;
    const approving = edit.estado === SCRIPT_STATE.ready && state.estado === SCRIPT_STATE.review;
    const failuresBefore = state.failures;
    state.pending++;
    state.queue = state.queue
      .then(async () => {
        if (expectedVersion !== undefined && expectedVersion !== state.editado) {
          notify.info("El guion cambió. Revisá la versión actual.");
          report?.(false);
          return;
        }
        // Never approve an earlier version or attach feedback after a conflicted or refused text save.
        const textRefused = PHRASE_FIELDS.some((field) => refusedFields.current.has(field));
        if (
          (approving && (refusedFields.current.size > 0 || state.failures !== failuresBefore)) ||
          ((edit.phraseReview || edit.moveOption || expectedVersion !== undefined) &&
            (textRefused || state.failures !== failuresBefore))
        ) {
          report?.(false);
          return;
        }
        try {
          const saved = await send(script.id, { ...edit, editado_base: state.editado });
          state.editado = saved.editado;
          state.estado = saved.estado;
          setStatus(saved.estado ?? SCRIPT_STATE.ready);
          setReviewed(saved);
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
          if (edit.moveOption) applyMoved(saved, edit.moveOption);
          onSaved(saved);
          report?.(true, saved);
        } catch (saveError) {
          state.failures += 1;
          report?.(false, undefined, reasonForPerson(saveError));
          const fields = savedFieldsOf(edit);
          settleFields(fields);
          if (saveError instanceof ApiError && saveError.status === 409) {
            // the version of now replaces everything on screen
            settleFields([...refusedFields.current.keys()]);
            notify.info(
              "Mientras editabas, el guion cambió (lo guardó Faro u otra pestaña). Te muestro la versión de ahora: volvé a hacer tu cambio.",
              CONFLICT_TOAST_MS,
            );
            await onConflict();
          } else if (expectedVersion !== undefined && !edit.moveOption) {
            // La persona todavía ve la propuesta. El documento local no tiene campos pendientes por este intento.
            console.warn(
              `ScriptEditor:save no pude aplicar la propuesta en ${script.id}`,
              saveError instanceof ApiError ? saveError.status : "sin respuesta",
            );
          } else if (edit.phraseReview) {
            console.error(
              `ScriptEditor:save no se pudo revisar ${script.id}/${edit.phraseReview.id}`,
              saveError instanceof ApiError ? saveError.status : "sin respuesta",
            );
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
      })
      .finally(() => {
        state.pending--;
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
    return save(
      {
        gancho: texts.hook,
        partes: texts.parts,
        cierre: texts.closing,
        ...(refusedFields.current.has("cierres_extra") ? { cierres_extra: closings.others } : {}),
      },
      (saved) => {
        if (!saved && autosave.current.lastTexts === key) autosave.current.lastTexts = "";
      },
    );
  }

  function saveVariants(rows: readonly VariantRow[] = variants): Promise<void> {
    clearTimeout(autosave.current.variantsTimer);
    const key = variantsKey(rows);
    if (key === autosave.current.lastVariants) return saving.current.queue;
    autosave.current.lastVariants = key;
    const filled = readVariants(rows).filter((variant) => variant.dice);
    return save(
      {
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
      },
    );
  }

  function onLineInput(): void {
    refreshMeter();
    clearTimeout(autosave.current.textsTimer);
    autosave.current.textsTimer = setTimeout(() => void saveTexts(), AUTOSAVE_DELAY_MS);
  }
  function onVariantInput(): void {
    refreshMeter();
    clearTimeout(autosave.current.variantsTimer);
    autosave.current.variantsTimer = setTimeout(() => void saveVariants(), AUTOSAVE_DELAY_MS);
  }

  function addVariant(): void {
    const kept = readVariants().filter((variant) => variant.dice);
    if (kept.length >= MAX_EXTRA_HOOKS) return;
    const keptRows = kept.map(variantRow);
    const rows = [...keptRows, variantRow({ dice: "" })];
    flushSync(() => setVariants(rows));
    refreshMeter(rows);
    const last = rows.at(-1);
    if (last) lines.current.variants.get(last.key)?.focus();
  }

  function removeVariant(key: number): void {
    const remainingRows = variants.filter((row) => row.key !== key);
    const rows = readVariants(remainingRows).map(variantRow);
    flushSync(() => setVariants(rows));
    refreshMeter(rows);
    void saveVariants(rows);
  }

  /** Remount only the moved group. Unrelated edits keep their caret and pending saves. */
  function applyMoved(saved: Script, movement: ScriptOptionMove): void {
    const hooks = movement.group === "hook";
    const rows = hooks ? saved.variantes.map(variantRow) : variants;
    flushSync(() => {
      if (hooks) {
        setOpening({ hook: saved.ganchos[0], key: opening.key + 1 });
        setVariants(rows);
      } else setClosings({ chosen: saved.cierre, others: saved.cierres_extra, key: closings.key + 1 });
    });
    refreshMeter(rows);
    autosave.current.lastTexts = textsKey();
    autosave.current.lastVariants = variantsKey(rows);
  }

  function chooseClosing(index: number): void {
    const others = [...closings.others];
    const picked = others[index];
    if (!picked) return;
    if (textOf(lines.current.closing)) {
      moveOption({ group: "closing", from: index + 1, to: 0 });
      return;
    }
    others.splice(index, 1);
    flushSync(() => setClosings({ chosen: picked, others, key: closings.key + 1 }));
    refreshMeter();
    autosave.current.lastTexts = textsKey();
    void save({ cierre: picked, cierres_extra: others }, (saved) => {
      if (saved) notify.info(`Listo: esa opción quedó como ${closing.phrase}.`);
      else autosave.current.lastTexts = "";
    });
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

  const openReading = useEffectEvent(() => {
    const texts = currentTexts();
    onReadingChange(true);
    setReading({
      title,
      hook: texts.hook,
      lines: texts.parts,
      closing: texts.closing,
      closingName: closing.name,
    });
  });

  const verifyReading = useEffectEvent(verifyForReading);

  // Both the guide and Claude read the saved script. Include rows changed while a previous save was in flight.
  const flushScript = useEffectEvent(() => {
    void saveTexts();
    void saveVariants();
    shareResources.flushTexts();
    postDescription.flush();
    return saving.current.queue;
  });

  const openVersions = useEffectEvent(onVersions);
  const requestDescription = useEffectEvent(() => askClaude(descriptionRequest(script.titulo)));

  useEffect(() => {
    if (!afterSave) return;
    const { action, failures, asked } = afterSave;
    let cancelled = false;

    async function runWhenSaved() {
      let pending = flushScript();
      while (true) {
        await pending;
        if (cancelled || !lines.current.hook?.isConnected) return;
        if (saving.current.failures !== failures) {
          setAfterSave(null);
          return;
        }
        if (action === "read") {
          if (refusedFields.current.size) {
            setAfterSave(null);
            notify.error("Revisá los cambios sin guardar antes de empezar a leer.");
            return;
          }
          let verified: Script;
          try {
            verified = await verifyReading();
          } catch (readError) {
            if (cancelled) return;
            setAfterSave(null);
            notify.error(`No se pudo verificar el guion. ${reasonForPerson(readError)} Volvé a intentar.`);
            return;
          }
          if (cancelled || !lines.current.hook?.isConnected) return;
          if (saving.current.queue !== pending) {
            pending = flushScript();
            continue;
          }
          if (verified.estado === SCRIPT_STATE.review || verified.editado !== saving.current.editado) {
            setAfterSave(null);
            notify.info(
              verified.estado === SCRIPT_STATE.review
                ? "El guion volvió a revisión."
                : "El guion cambió. Revisalo antes de empezar a leer.",
            );
            return;
          }
        }
        const latest = flushScript();
        if (latest === pending) {
          setAfterSave(null);
          if (action === "versions") {
            if (refusedFields.current.size) notify.error("Revisá los cambios sin guardar antes de ver las versiones.");
            else openVersions(asked);
          } else if (action === "read") openReading();
          else if (action === "description") requestDescription();
          else
            void navigate({
              to: "/preproduction",
              search: { record: 1 },
              hash: scriptHash(script.id),
              state: { recordingFrom: script.id },
            });
          return;
        }
        pending = latest;
      }
    }

    void runWhenSaved();
    return () => {
      cancelled = true;
    };
  }, [afterSave, navigate, script.id]);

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
  const startOf = (line: number) => formatMinutesSeconds(measure.starts[line] ?? 0);
  const recorded = status === SCRIPT_STATE.recorded;
  const reviewing = status === SCRIPT_STATE.review;
  // Cada fila local ya conoce su cámara, incluso si todavía no se confirmó el guardado de un gancho nuevo.
  // A verdict belongs to the saved words. While someone types, the version on screen is another one.
  const hookUnsaved = plainTextOf(lineTexts.hook) !== plainTextOf(reviewed.ganchos[0]?.dice);
  const savedClosings = reviewed.cierres_extra ?? [];
  const sharedTextUnsaved =
    plainTextOf(lineTexts.closing) !== plainTextOf(reviewed.cierre) ||
    closings.others.length !== savedClosings.length ||
    closings.others.some((text, index) => plainTextOf(text) !== plainTextOf(savedClosings[index])) ||
    // a short text is read in the description too
    (isShortText(reviewed.forma) && postDescription.text.trim() !== reviewed.descripcion.trim()) ||
    reviewed.partes.some((part, index) => plainTextOf(lineTexts.parts[index]) !== plainTextOf(part.texto));
  const readingUnsaved =
    sharedTextUnsaved ||
    hookUnsaved ||
    variantTexts.some((text, index) => text !== plainTextOf(reviewed.variantes?.[index]?.dice));
  const reviewTools: ReviewTools | undefined = reviewing
    ? {
        values: reviewed.phraseReviews,
        disabled: !online || changingStatus || moving,
        async save(phraseReview) {
          // Flush pending text first. The queue checks the result before it sends any feedback.
          void saveTexts();
          void saveVariants();
          let accepted = false;
          await save({ phraseReview }, (saved) => {
            accepted = saved;
          });
          return accepted;
        },
      }
    : undefined;
  function readyForProposal() {
    const state = saving.current;
    if (state.pending || refusedFields.current.size || state.editado !== reviewed.editado) return false;
    // Los últimos textos enviados todavía pueden haber sido rechazados. Compará con la respuesta confirmada.
    const confirmed = confirmedKeys(reviewed);
    return textsKey() === confirmed.lastTexts && variantsKey() === confirmed.lastVariants;
  }

  /** Usar la misma cola y versión que la edición manual sin cambiar la frase antes de la confirmación. */
  async function acceptProposal(change: Suggestion) {
    const blocked = "Terminá de guardar los cambios del guion antes de aceptar la propuesta.";
    if (!readyForProposal() || moving || changingStatus || !online) return { error: blocked };
    const [group, number] = change.id.split("-");
    const index = Number(number ?? 1) - 1;
    const row = variants.filter((variant) => textOf(lines.current.variants.get(variant.key)))[index - 1];
    const target =
      group === "body"
        ? lines.current.parts[index]
        : group === "hook"
          ? index === 0
            ? lines.current.hook
            : row && lines.current.variants.get(row.key)
          : index === 0
            ? lines.current.closing
            : null;
    const original = textOf(target);
    setMoving(true);
    let result: { version: number } | { error: string } = { error: blocked };
    await save(
      suggestedEdit(reviewed, change),
      (saved, confirmed, problem) => {
        if (!saved || !confirmed) {
          result = { error: problem ?? blocked };
          return;
        }
        if (target && textOf(target) === original) target.textContent = change.propuesta;
        else if (group === "closing" && index > 0)
          setClosings((current) => ({ ...current, others: confirmed.cierres_extra }));
        Object.assign(autosave.current, confirmedKeys(confirmed));
        refreshMeter();
        result = { version: confirmed.editado };
      },
      change.version,
    ).finally(() => setMoving(false));
    return result;
  }

  function changeStatus(estado: ScriptStatus) {
    if (changingStatus || moving) return;
    if (reviewing) {
      const { hook, parts } = currentTexts();
      const missing = parts.findIndex((part) => !plainTextOf(part).trim());
      const emptyHook = !plainTextOf(hook).trim();
      if (emptyHook || missing >= 0) {
        const phrase = emptyHook ? "el gancho" : `la línea ${missing + 1}`;
        notify.error(`Completá ${phrase} antes de aprobar el guion.`);
        (emptyHook ? lines.current.hook : lines.current.parts[missing])?.focus();
        return;
      }
    }
    setChangingStatus(true);
    if (reviewing) {
      void saveTexts();
      void saveVariants();
      postDescription.flush();
      shareResources.flushTexts();
    }
    void save({ estado }, () => setChangingStatus(false));
  }
  const allVariantsFilled = variantFilled.every(Boolean);
  const canMove = online && !changingStatus;
  const canMoveHooks = canMove && allVariantsFilled && !!plainTextOf(lineTexts.hook).trim();
  const canMoveClosings = canMove && !!plainTextOf(lineTexts.closing).trim();
  // Undo may outlive this render or even this script. Only invert the same confirmed version.
  const undoMove = useRef<((move: ScriptOptionMove, version: number) => void) | null>(null);
  const lastOrderNotice = useRef<string | null>(null);
  function moveOption(movement: ScriptOptionMove, undoVersion?: number) {
    const { group, from, to } = movement;
    if (moving || !(group === "hook" ? canMoveHooks : canMoveClosings)) {
      if (undoVersion !== undefined)
        notify.info("Ya no se puede deshacer. Completá las opciones y volvé a ordenarlas.");
      return;
    }
    const trigger = document.activeElement;
    void saveTexts();
    void saveVariants();
    setMoving(true);
    void save(
      { moveOption: movement },
      (saved) => {
        flushSync(() => setMoving(false));
        if (!saved) return;
        const returningFromUndo = undoVersion !== undefined && document.activeElement === trigger;
        if (undoMove.current && (document.activeElement === document.body || returningFromUndo)) {
          document
            .getElementById(SCRIPT_SECTION_ID)
            ?.querySelector<HTMLButtonElement>(`[data-option-index="${group}-${to}"]`)
            ?.focus({ preventScroll: true });
        }
        if (undoVersion !== undefined) return;
        const version = saving.current.editado;
        // El aviso activo se actualiza en su lugar. Al cerrarlo, el siguiente necesita un ID propio.
        const id = lastOrderNotice.current ?? `script-order-${script.id}-${version}`;
        lastOrderNotice.current = id;
        notify.undoable(
          group === "hook" ? "Gancho reordenado." : "Cierre reordenado.",
          () => {
            if (!undoMove.current || saving.current.editado !== version) {
              notify.info("El guion cambió. Volvé a ordenar las opciones.");
              return;
            }
            undoMove.current({ group, from: to, to: from }, version);
          },
          {
            id,
            onClose: () => {
              if (lastOrderNotice.current === id) lastOrderNotice.current = null;
            },
          },
        );
      },
      undoVersion,
    );
  }
  const hookOrder = useOptionOrder("hook", variants.length + 1, canMoveHooks && unfolded.hooks, moveOption);
  const closingOrder = useOptionOrder(
    "closing",
    closings.others.length + 1,
    canMoveClosings && unfolded.closings,
    moveOption,
  );
  useEffect(() => {
    undoMove.current = moveOption;
    return () => {
      undoMove.current = null;
    };
  });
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
    <section
      id={SCRIPT_SECTION_ID}
      aria-label="Guion abierto"
      className="xl:grid xl:grid-cols-[minmax(0,1fr)_var(--summary-width)] xl:grid-rows-[auto_1fr] xl:gap-x-(--summary-gap)"
    >
      <header className="flex flex-col items-start gap-3 xl:flex-row xl:justify-between xl:gap-5">
        <h1
          className={cn(
            "m-0 min-w-0 display-title text-3xl leading-[1.1] [overflow-wrap:anywhere] sm:text-4xl",
            KEY_WORDS,
          )}
          dangerouslySetInnerHTML={{ __html: scriptHtml(script.titulo) || "Tu guion" }}
        />
        <ScriptActions
          spoken={!shortText}
          recorded={recorded}
          hasProject={projectId !== null}
          online={online}
          onRead={() => setAfterSave({ action: "read", failures: saving.current.failures })}
          verifyingReading={afterSave?.action === "read"}
          onRecord={() => setAfterSave({ action: "guide", failures: saving.current.failures })}
          preparingRecording={afterSave !== null || shareResources.uploading}
          onCopy={() => void copyScript()}
          reviewing={reviewing}
          changingStatus={changingStatus || moving}
          onToggleReview={() => changeStatus(reviewing ? SCRIPT_STATE.ready : SCRIPT_STATE.review)}
          onToggleRecorded={() => changeStatus(recorded ? SCRIPT_STATE.ready : SCRIPT_STATE.recorded)}
          onAnotherVersion={() => askClaude(anotherVersionRequest(script.titulo))}
          onScale={openScale}
          onDelete={onDelete}
          related={
            hasLocalWorkspace() ? { resource: "script:" + script.id, open: () => setRelatedOpen(true) } : undefined
          }
        />
      </header>
      <ScriptAside
        versions={
          <ScriptVersions
            label={versionsLabel}
            disabled={!online || changingStatus || moving || afterSave?.action === "versions"}
            open={() => setAfterSave({ action: "versions", failures: saving.current.failures })}
          />
        }
        status={status}
        intencion={decisions.intencion}
        forma={decisions.forma}
        idea={script.idea ?? ""}
        expanded={unfolded.details}
        setExpanded={(details) => onUnfold({ details })}
      >
        <ScriptTabs
          panels={panels}
          missingResource={missingResource}
          open={unfolded.panel}
          onChange={(panel) => onUnfold({ panel })}
          content={{
            description: (
              <div className="grid gap-3">
                <CopyableText
                  label="Descripción de la publicación"
                  copyLabel="Copiar descripción"
                  placeholder="Abrí con algo que le pase a quien mira y adelantá qué va a descubrir en el Reel."
                  value={postDescription.text}
                  online={online}
                  onChange={postDescription.change}
                  onCommit={postDescription.flush}
                  onCopy={() => void copyDescription()}
                />
                {shortText ? (
                  <PassageNotes script={reviewed} at="D" unsaved={sharedTextUnsaved} jump={passageJump} />
                ) : null}
                <div>
                  <AskClaudeButton
                    disabled={!online || afterSave !== null || askingClaude}
                    onClick={() => setAfterSave({ action: "description", failures: saving.current.failures })}
                  >
                    {postDescription.text.trim() ? "Mejorar con Faro" : "Escribir con Faro"}
                  </AskClaudeButton>
                </div>
              </div>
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
                onAskClaude={() => askClaude(resourceRequest(script.titulo, decisions.pedido))}
              />
            ),
          }}
        >
          {shortText || versions.length === 1 ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              {shortText ? (
                <ReadingTime phrases={[lineTexts.hook, ...lineTexts.parts, lineTexts.closing]} />
              ) : (
                <ScriptDurations versions={versions} requestedSeconds={requestedSeconds} />
              )}
            </div>
          ) : null}
          <div className="not-first:mt-4 not-first:border-t border-border not-first:pt-4 text-foreground">
            <ScriptDecisions decisions={decisions} online={online} onChange={changeDecisions} />
            <ScriptCuts scriptId={script.id} editado={reviewed.editado} />
            {script.idea ? (
              <div className="mt-4">
                <h2 className="m-0 text-sm font-medium">Tu idea</h2>
                <p className="mt-1.5 mb-3 text-sm leading-normal whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                  {script.idea}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="max-w-full h-auto py-1.5 whitespace-normal"
                  onClick={() => onUseIdea(script.idea ?? "")}
                >
                  <Lightbulb aria-hidden="true" />
                  Escribir otro guion con esta idea
                </Button>
              </div>
            ) : null}
          </div>
        </ScriptTabs>
      </ScriptAside>
      {relatedOpen ? <RelatedPieces resource={"script:" + script.id} close={() => setRelatedOpen(false)} /> : null}
      <div className="min-w-0">
        {hasLocalWorkspace() ? (
          <ScriptProposals
            script={reviewed}
            canRead={readyForProposal}
            accept={acceptProposal}
            disabled={!online || moving || changingStatus || !!reading}
          />
        ) : null}
        <InterestSummary script={reviewed} unsaved={readingUnsaved} onShow={showPassage} />
        {hasDeliveryNotes ? (
          <div className="mt-3 -mb-3 flex justify-end">
            <DeliveryToggle shown={deliveryShown} onChange={setDeliveryShown} />
          </div>
        ) : null}
        <ol
          className="@container/script m-0 mt-4 grid list-none gap-3.5 p-0"
          aria-label="Tu guion"
          inert={moving}
          aria-busy={moving}
        >
          <OptionBlock
            key={`hook-${opening.key}`}
            order={hookOrder}
            index={0}
            className={cn(LINE_GRID, "group/phrase")}
          >
            <LineTime start={startOf(0)} labeled />
            <div className="min-w-0">
              {versions.length > 1 ? (
                <OptionLabel order={hookOrder} index={0} name="G1 · Trial Reel" />
              ) : (
                <PhraseLabel name="Gancho" />
              )}
              <VersionVerdict
                script={reviewed}
                opening={1}
                unsaved={sharedTextUnsaved || hookUnsaved}
                onShow={showPassage}
                onVersion={showVersion}
              />
              <div className={PHRASE_BODY}>
                <PhraseWithCamera
                  phraseName="el gancho"
                  shotCount={hookShots.length}
                  onOpenCamera={() => openCamera("hook")}
                >
                  <EditableLine
                    label="Gancho"
                    field="hook-1"
                    html={hookHtml}
                    className="font-semibold"
                    lineRef={(element) => {
                      lines.current.hook = element;
                    }}
                    onInput={onLineInput}
                    onLeave={() => void saveTexts()}
                  />
                </PhraseWithCamera>
                <PhraseReview
                  tools={reviewTools}
                  id="hook-1"
                  name="el gancho"
                  text={lineTexts.hook}
                  savedText={reviewed.ganchos[0]?.dice ?? ""}
                />
              </div>
              <PassageNotes
                script={reviewed}
                at="G"
                opening={1}
                unsaved={sharedTextUnsaved || hookUnsaved}
                jump={passageJump}
              />
              <DeliveryNote note={chosenHook?.como_decirlo} shown={deliveryShown} />
            </div>
          </OptionBlock>
          <li className={cn("-mt-2", UNDER_FIRST_COLUMN)}>
            {/* kept in the page while folded: the hooks are read from the DOM to save and copy them */}
            <Collapsible
              label={extraHooksLabel}
              open={unfolded.hooks}
              onOpenChange={(hooks) => onUnfold({ hooks })}
              keepMounted
            >
              <div className="grid gap-3 pt-1 pb-3">
                <div className="justify-self-start">
                  {!shortText && variants.length ? (
                    <CompareOpenings
                      scriptId={script.id}
                      durations={<ScriptDurations versions={versions} requestedSeconds={requestedSeconds} />}
                      pace={script.ritmo || wordsPerSecond}
                      openings={[
                        { ...chosenHook, dice: lineTexts.hook },
                        ...variants.map((row, index) => ({ ...row.saved, dice: variantTexts[index] ?? "" })),
                      ]}
                    />
                  ) : null}
                </div>
                {variants.map((row, index) => {
                  // the number a hook is saved with: its place among the hooks that have text (an empty row takes none)
                  const empty = variantFilled[index] === false;
                  const number = empty ? index + 2 : variantFilled.slice(0, index).filter(Boolean).length + 2;
                  const label = empty && variantFilled.slice(index + 1).some(Boolean) ? "vacío" : String(number);
                  return (
                    <OptionBlock
                      key={row.key}
                      order={hookOrder}
                      index={index + 1}
                      className="group/phrase grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1"
                    >
                      <div className="min-w-0">
                        <OptionLabel
                          order={hookOrder}
                          index={index + 1}
                          name={empty ? "Nuevo" : `G${number}`}
                          detail="Trial Reel"
                        />
                        {!empty ? (
                          <VersionVerdict
                            onShow={showPassage}
                            onVersion={showVersion}
                            script={reviewed}
                            opening={number}
                            unsaved={
                              sharedTextUnsaved ||
                              plainTextOf(variantTexts[index]) !== plainTextOf(reviewed.variantes?.[number - 2]?.dice)
                            }
                          />
                        ) : null}
                        <div className={PHRASE_BODY}>
                          <PhraseWithCamera
                            phraseName={`el gancho ${label}`}
                            shotCount={row.saved.tomas?.length ?? 0}
                            onOpenCamera={() => openCamera(`variant-${row.key}`)}
                          >
                            <EditableLine
                              label={`Gancho ${label}`}
                              field={`hook-${number}`}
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
                          {!empty ? (
                            <PhraseReview
                              tools={reviewTools}
                              id={`hook-${number}`}
                              name={`el gancho ${number}`}
                              text={variantTexts[index] ?? ""}
                              savedText={reviewed.variantes?.[number - 2]?.dice ?? ""}
                            />
                          ) : null}
                        </div>
                        <PassageNotes
                          jump={passageJump}
                          script={reviewed}
                          at="G"
                          opening={number}
                          unsaved={
                            sharedTextUnsaved ||
                            plainTextOf(variantTexts[index]) !== plainTextOf(reviewed.variantes?.[number - 2]?.dice)
                          }
                        />
                        <DeliveryNote note={row.saved.como_decirlo} shown={deliveryShown} />
                      </div>
                      <IconButton
                        label={`Quitar el gancho ${label}`}
                        icon={<X />}
                        size="icon-sm"
                        className="mt-5"
                        onClick={() => removeVariant(row.key)}
                      />
                    </OptionBlock>
                  );
                })}
                <div className="flex flex-wrap items-center gap-2">
                  {variants.length < MAX_EXTRA_HOOKS ? (
                    <>
                      <Button variant="outline" size="sm" onClick={addVariant}>
                        <Plus aria-hidden="true" />
                        Gancho extra
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => askClaude(extraHookRequest(script.titulo))}>
                        <SparklesIcon />
                        Pedirle otro a Faro
                      </Button>
                    </>
                  ) : null}
                  <span className="text-[13px] leading-snug text-muted-foreground">{variantsNote}</span>
                </div>
              </div>
            </Collapsible>
          </li>
          {partHtml.map((html, index) => (
            <li key={index} className={cn(LINE_GRID, "group/phrase")}>
              <LineTime start={startOf(index + 1)} />
              <div className="min-w-0">
                <div className={PHRASE_BODY}>
                  <PhraseWithCamera
                    phraseName={`la línea ${index + 1}`}
                    shotCount={script.partes[index]?.tomas?.length ?? 0}
                    onOpenCamera={() => openCamera(`line-${index}`)}
                  >
                    <EditableLine
                      label={`Línea ${index + 1}`}
                      field={`body-${index + 1}`}
                      html={html}
                      lineRef={(element) => {
                        lines.current.parts[index] = element;
                      }}
                      onInput={onLineInput}
                      onLeave={() => void saveTexts()}
                    />
                  </PhraseWithCamera>
                  <PhraseReview
                    tools={reviewTools}
                    id={`body-${index + 1}`}
                    name={`la línea ${index + 1}`}
                    text={lineTexts.parts[index] ?? ""}
                    savedText={reviewed.partes[index]?.texto ?? ""}
                  />
                </div>
                <PassageNotes script={reviewed} at={`B${index + 1}`} unsaved={readingUnsaved} jump={passageJump} />
                <DeliveryNote note={script.partes[index]?.como_decirlo} shown={deliveryShown} />
              </div>
            </li>
          ))}
          {shortText && !closings.chosen && !lineTexts.closing ? null : (
            <OptionBlock
              key={`closing-${closings.key}`}
              order={closingOrder}
              index={0}
              className={cn(LINE_GRID, "group/phrase")}
            >
              <LineTime start={startOf(partHtml.length + 1)} labeled />
              <div className="min-w-0">
                <OptionLabel order={closingOrder} index={0} name={closing.name} />
                <div className={PHRASE_BODY}>
                  <PhraseWithCamera
                    phraseName={closing.phrase}
                    shotCount={closingShots.length}
                    onOpenCamera={() => openCamera("closing")}
                  >
                    <EditableLine
                      label={closing.name}
                      field={closingReviewId(1)}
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
                  <PhraseReview
                    tools={reviewTools}
                    id="closing"
                    name="el cierre"
                    text={lineTexts.closing}
                    savedText={reviewed.cierre ?? ""}
                  />
                </div>
                <PassageNotes script={reviewed} at="C" unsaved={readingUnsaved} jump={passageJump} />
                <DeliveryNote note={script.cierre_como_decirlo} shown={deliveryShown} />
              </div>
            </OptionBlock>
          )}
          {closings.others.length ? (
            <li className={cn("-mt-2", UNDER_FIRST_COLUMN)}>
              <Collapsible
                label={otherClosingsLabel}
                open={unfolded.closings}
                onOpenChange={(open) => onUnfold({ closings: open })}
                keepMounted
              >
                <div className="grid gap-3 pt-1">
                  {closings.others.map((other, index) => (
                    <OptionBlock
                      order={closingOrder}
                      index={index + 1}
                      key={`${closings.key}-${index}`}
                      className="group/phrase grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3"
                    >
                      <div className="min-w-0">
                        {closingOrder ? (
                          <OptionLabel order={closingOrder} index={index + 1} name={`Cierre ${index + 2}`} />
                        ) : null}
                        <div className={PHRASE_BODY}>
                          <p
                            className={cn("m-0 text-muted-foreground", PHRASE_TEXT, KEY_WORDS)}
                            {...{ [CHAT_FIELD_ATTRIBUTE]: closingReviewId(index + 2) }}
                            dangerouslySetInnerHTML={{ __html: scriptHtml(other) }}
                          />
                          <PhraseReview
                            tools={reviewTools}
                            id={closingReviewId(index + 2)}
                            name={`el cierre ${index + 2}`}
                            text={other}
                            savedText={reviewed.cierres_extra?.[index] ?? ""}
                          />
                        </div>
                        <PassageNotes
                          script={reviewed}
                          at={`C${index + 2}`}
                          unsaved={readingUnsaved}
                          jump={passageJump}
                        />
                      </div>
                      <Button variant="outline" size="sm" onClick={() => chooseClosing(index)}>
                        <Check aria-hidden="true" />
                        Elegir
                      </Button>
                    </OptionBlock>
                  ))}
                </div>
              </Collapsible>
            </li>
          ) : null}
        </ol>
      </div>
      {reading ? (
        <ReadingMode
          script={reading}
          wordsPerSecond={script.ritmo || wordsPerSecond}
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
