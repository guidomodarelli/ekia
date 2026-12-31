/**
 * Where the verdicts of a script live (`comun/script-verdicts.ts` says what they are). Each one is an object written
 * once, `preproduction/verdicts/<script>/<instant>-<id>.json`: a later edit or a later reading never touches it.
 */
import { checkedInterest, hasPassage } from "./script-interest.ts";
import { forOpening } from "../../comun/script-interest.ts";
import { alternateClosingNumber } from "../../comun/script-review.ts";
import { canonical } from "../../comun/document-diff.ts";
import {
  OBSERVATION_FIELDS,
  OBSERVATION_KINDS,
  OBSERVATION_SEVERITIES,
  OBSERVATION_SEVERITY,
  READING_CHANGES,
  VERDICT_DECISIONS,
  blocksApproval,
  isApproved,
  type FirstImpression,
  type FoundObservation,
  type ReadingGuidance,
  type ReadingNotes,
  type ReadingObservation,
  type ObservationInterval,
  type ScriptVerdict,
  type ScriptVerdicts,
  type ScriptVersion,
  type ReadingChange,
  type StaleReading,
} from "../../comun/script-verdicts.ts";
import type { RevisionContent, RevisionSummary } from "../../comun/revisions.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { openingsOf, readingBasisOf, type Hook, type Script } from "./preproduction.ts";
import { readProtections } from "./protections.ts";
import { contentOf, listRevisions, readRevision, revisionOfDraft, withContent } from "./revisions.ts";
import { signalsOf } from "./script-signals.ts";
import { measuredPace } from "./speaking-pace.ts";
import { isShortText } from "./short-text.ts";

const VERDICTS = "preproduction/verdicts/";
const VERSION_ID_LENGTH = 16;
const MAX_FINGERPRINT_LENGTH = 128;
const TOP_SCORE = 10;
const MAX_OBSERVATIONS = 60;
const MAX_TEXT_LENGTH = 2000;
/** The rubric of the work folder has eight. */
const MAX_CRITERIA = 20;
const CRITERION = /^[a-z][a-z-]{0,39}$/i;
const PLACE = /^(?:G|B[1-9]\d*|C|D)$/;
const LOST_VERSION = "El texto que se leyó no quedó en el historial. Volvé a leer la versión de ahora.";
const LOST_OBSERVATION = "Esa observación ya no está. Actualizá la página.";
const ANOTHER_VERSION = "Ese dictamen es de otra versión. Volvé a leer la apertura con su desarrollo y su cierre.";

/** A short name for a content: the same one gives the same name. */
export async function contentId(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, VERSION_ID_LENGTH);
}

/** What is recorded with an opening. Its label for the person who writes is not part of it. */
const recorded = ({ dice, placa, tomas, como_decirlo }: Hook) => ({ dice, placa, tomas, como_decirlo });

/** The versions of a script as it is now, one for each opening with the chosen closing. */
export async function versionsOf(script: Script): Promise<ScriptVersion[]> {
  const [body, closing, brief] = await Promise.all([
    contentId(script.partes),
    contentId([
      script.cierre,
      script.cierre_tomas,
      script.cierre_como_decirlo,
      ...(script.cierres_extra ?? []).map((text, index) => [text, script.cierres_extra_tomas?.[index]]),
    ]),
    contentId([
      script.intencion,
      script.forma,
      script.pedido,
      // a short text is read in the description too
      isShortText(script.forma) ? script.descripcion : "",
    ]),
  ]);
  return await Promise.all(
    [script.ganchos[0], ...(script.variantes ?? [])].map(async (hook, index) => {
      const parts = { opening: await contentId(recorded(hook)), body, closing, brief };
      return { opening: index + 1, id: await contentId(parts), parts };
    }),
  );
}

async function verdictKeys(env: Bindings, script: string): Promise<string[]> {
  const prefix = `${VERDICTS}${script}/`;
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix, ...(cursor ? { cursor } : {}) });
    keys.push(...page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys.sort((first, second) => (first < second ? 1 : -1));
}

/** Whether it has what a reading keeps today. One without it cannot be shown: that version counts as not read. */
const isWhole = (stored: unknown): stored is ScriptVerdict =>
  isPlainObject(stored) &&
  typeof stored.readAt === "string" &&
  Array.isArray(stored.versions) &&
  Array.isArray(stored.observations) &&
  Array.isArray(stored.missing) &&
  isPlainObject(stored.impressions);

/** Every verdict of a script, newest first. */
export async function listVerdicts(env: Bindings, script: string): Promise<ScriptVerdict[]> {
  const stored = await Promise.all((await verdictKeys(env, script)).map((key) => env.VIDEOS.get(key)));
  const verdicts = await Promise.all(stored.flatMap((object) => (object ? [object.json<unknown>()] : [])));
  return verdicts.filter(isWhole);
}

/** The text of a script while it had that draft. @throws a 409 when it is not there any more. */
export async function scriptOfDraft(env: Bindings, script: Script, draft: string): Promise<Script> {
  if (script.draft?.id === draft) return script;
  const revision = await revisionOfDraft(env, "scripts", script.id, draft);
  return revision ? withContent("scripts", script, revision.content) : fail(409, LOST_VERSION);
}

/**
 * The text a reading had in front: the one of now or, when it arrives late, the revision that has every version it
 * names. Without one it gives the text of now, and {@link checkedVerdict} says what is wrong.
 */
export async function readText(
  env: Bindings,
  script: Script,
  body: unknown,
): Promise<{ versions: ScriptVersion[]; revision: RevisionSummary | null; text: Script }> {
  const live = await versionsOf(script);
  const named = isPlainObject(body) && Array.isArray(body.versions) ? body.versions.filter(isPlainObject) : [];
  const hasAll = (versions: readonly ScriptVersion[]) =>
    named.every((sent) => versions.some(({ id, opening }) => id === sent.id && opening === sent.opening));
  const basis = isPlainObject(body) ? readingBasisOf(body.basis) : undefined;
  const matches = (known: Script["readingBasis"]) =>
    !basis ||
    (known?.audience === basis.audience && JSON.stringify(known.references) === JSON.stringify(basis.references));
  const sameWords = hasAll(live);
  if (sameWords && matches(script.readingBasis)) return { versions: live, revision: null, text: script };
  for (const summary of await listRevisions(env, "scripts", script.id)) {
    const revision = await readRevision(env, "scripts", script.id, summary.number);
    if (!revision) continue;
    const previous = withContent("scripts", script, revision.content);
    const versions = await versionsOf(previous);
    if (hasAll(versions) && matches(revision.readingBasis)) return { versions, revision: summary, text: previous };
  }
  return { versions: live, revision: null, text: script };
}

/** What is not the same as when that version was read. What one of the two sides does not know is not compared. */
export function changesSince(
  verdict: ScriptVerdict,
  read: ScriptVersion,
  version: ScriptVersion,
  script: Script,
  pace: number,
): ReadingChange[] {
  const { readingBasis: basis } = script;
  const source = verdict.basis?.references[read.opening - 1];
  const sourceNow = sourceOf(script, version.opening);
  const same: Record<ReadingChange, boolean> = {
    opening: read.parts.opening === version.parts.opening,
    body: read.parts.body === version.parts.body,
    closing: read.parts.closing === version.parts.closing,
    brief: read.parts.brief === version.parts.brief,
    audience: !basis || !verdict.basis || basis.audience === verdict.basis.audience,
    references: !source || !sourceNow || source === sourceNow,
    pace: verdict.pace === null || verdict.pace.toFixed(2) === pace.toFixed(2),
  };
  return READING_CHANGES.filter((change) => !same[change]);
}

/** The version of a verdict that is this one, or the one it comes from. */
const ancestorOf = ({ versions }: ScriptVerdict, version: ScriptVersion): ScriptVersion | undefined =>
  versions.find((read) => read.id === version.id && read.opening === version.opening) ??
  versions.find((read) => read.id === version.id) ??
  versions.find((read) => read.parts.opening === version.parts.opening) ??
  versions.find((read) => read.opening === version.opening);

/** The sources the kit gave to an opening, also when the person changed its place later. Undefined when it gave none. */
function sourceOf(script: Script, opening: number): string | undefined {
  const { readingBasis: basis } = script;
  if (!basis) return undefined;
  const text = openingsOf(script)[opening - 1]!;
  const place = basis.openings[opening - 1] === text ? opening - 1 : basis.openings.indexOf(text);
  return basis.references[place];
}

/** What a verdict found in an opening it read, with what every version shares. */
const foundIn = ({ id, observations }: ScriptVerdict, { opening }: ScriptVersion): FoundObservation[] =>
  observations
    .map(({ intervals, ...sent }, index) => {
      const interval = intervals?.[opening];
      return { ...sent, id: `${id}-${index}`, ...(interval ? { interval } : {}) };
    })
    .filter((found) => (found.opening ?? opening) === opening);

/** Only a current observation can receive a new answer. Opening numbers follow any reordering. */
export async function observationOf(env: Bindings, script: Script | null, id: unknown): Promise<FoundObservation> {
  if (!script) return fail(409, LOST_OBSERVATION);
  const { versions } = await verdictsOf(env, script);
  const found = versions.flatMap(({ verdict }) => verdict?.observations ?? []);
  return found.find((one) => one.id === id) ?? fail(409, LOST_OBSERVATION);
}

const PART_OF_CHANGE: Partial<Record<ReadingChange, string>> = { opening: "hook", body: "body", closing: "closing" };

/** What the page shows when a script is opened: which versions were read as they are now, and with what result. */
export async function verdictsOf(env: Bindings, script: Script): Promise<ScriptVerdicts> {
  const [versions, verdicts, pace, protections] = await Promise.all([
    versionsOf(script),
    listVerdicts(env, script.id),
    measuredPace(env),
    readProtections(env, "scripts", script.id),
  ]);
  // a late report is of an older text: it does not take the place of a reading of a later one
  const newest = [...verdicts];
  newest.sort((first, second) => second.revision - first.revision);
  return {
    editado: script.editado,
    versions: await Promise.all(
      versions.map(async (version) => {
        const signals = await signalsOf(env, script.id, version, versions);
        // the last reading of these words rules, also when it is older than one of other words
        const last =
          newest.find((verdict) => verdict.versions.some((read) => read.id === version.id)) ??
          newest.find((verdict) => ancestorOf(verdict, version));
        if (!last) return { ...version, signals, verdict: null, stale: null, unchecked: [] };
        const read = ancestorOf(last, version)!;
        const observations = foundIn(last, read);
        const changed = changesSince(last, read, version, script, pace);
        const unchecked = protections.filter(
          ({ mode, part, at }) =>
            mode === "meaning" && (at > last.readAt || changed.some((change) => PART_OF_CHANGE[change] === part)),
        );
        if (changed.length) {
          const { at, revision, decision, score, missing, pace: paceThen } = last;
          const stale: StaleReading = { at, revision, decision, score, missing, pace: paceThen, changed, observations };
          return { ...version, signals, verdict: null, stale, unchecked };
        }
        // the person can change the order of the openings after the reading
        const { opening } = read;
        const { versions: _versions, impressions, guidance, ...verdict } = last;
        const promise = guidance?.promises[opening];
        return {
          ...version,
          signals,
          stale: null,
          unchecked,
          verdict: {
            ...verdict,
            ...(last.interest
              ? { interest: forOpening(last.interest, opening, version.opening), originalOpening: opening }
              : {}),
            impression: impressions[opening] ?? null,
            ...(guidance && promise ? { direction: { promise, priority: guidance.priority } } : {}),
            preferred: last.versions.length > 1 && last.best === opening,
            observations: observations.map((sent) => (sent.opening ? { ...sent, opening: version.opening } : sent)),
          },
        };
      }),
    ),
    verdicts,
  };
}

/** The openings that have a valid reading now and would lose it with that text. */
export async function readingsLost(env: Bindings, script: Script, content: RevisionContent) {
  const [now, after] = await Promise.all([
    verdictsOf(env, script),
    verdictsOf(env, withContent("scripts", script, content)),
  ]);
  return after.versions.flatMap(({ opening, stale }) =>
    stale && now.versions.some((version) => version.verdict && version.opening === opening)
      ? [{ opening, changed: stale.changed }]
      : [],
  );
}

const isText = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= MAX_TEXT_LENGTH;

function checkedIntervals(value: unknown, readings: readonly ScriptVersion[]): Record<string, ObservationInterval> {
  if (!isPlainObject(value)) return fail(400, "Los intervalos se indican por apertura leída.");
  const result: Record<string, ObservationInterval> = {};
  for (const [number, interval] of Object.entries(value)) {
    if (!readings.some(({ opening }) => String(opening) === number) || !isPlainObject(interval))
      return fail(400, "El intervalo tiene que corresponder a la apertura que se leyó.");
    const { source, start, end } = interval;
    if (
      source !== "estimated" ||
      typeof start !== "number" ||
      typeof end !== "number" ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start
    )
      return fail(400, "Indicá un intervalo estimado en segundos, con inicio y fin en orden.");
    result[number] = { source, start, end };
  }
  return result;
}

function checkedObservation(value: unknown, read: readonly ScriptVersion[]): ReadingObservation {
  const sent = isPlainObject(value) ? value : {};
  const kind = OBSERVATION_KINDS.find((known) => known === sent.kind);
  const field = OBSERVATION_FIELDS.find((known) => known === sent.field);
  const { at, opening, quote, reason, fix } = sent;
  const alternate = typeof at === "string" && alternateClosingNumber(at) !== undefined;
  if (
    !kind ||
    !field ||
    !isText(at) ||
    (!PLACE.test(at) && !alternate) ||
    !isText(quote) ||
    !isText(reason) ||
    !isText(fix)
  )
    return fail(400, "Cada observación necesita lugar, frase, tipo, motivo y cambio.");
  const version = read.find((known) => known.opening === opening);
  if (at === "G" && !version) return fail(400, "Cada observación de una apertura tiene que ser de una que se leyó.");
  if (at !== "G" && opening !== undefined) return fail(400, "Solo una apertura lleva número. El resto es común.");
  const severity = OBSERVATION_SEVERITIES.find((known) => known === sent.severity);
  if (sent.severity !== undefined && !severity)
    return fail(400, "La gravedad debe indicar si el hallazgo bloquea o aconseja un cambio.");
  if (sent.intervals !== undefined && (field !== "text" || at === "D" || alternate))
    return fail(400, "Solo las frases de locución de la versión elegida admiten un intervalo de voz estimado.");
  return {
    at,
    field,
    quote,
    kind,
    reason,
    fix,
    ...(version ? { opening: version.opening } : {}),
    severity: kind === "error" ? OBSERVATION_SEVERITY.blocking : (severity ?? OBSERVATION_SEVERITY.advice),
    ...(sent.intervals === undefined
      ? {}
      : { intervals: checkedIntervals(sent.intervals, version ? [version] : read) }),
  };
}

function checkedGuidance(value: unknown, read: readonly ScriptVersion[]): ReadingGuidance | undefined {
  if (value === undefined) return;
  if (!isPlainObject(value) || !isPlainObject(value.promises) || !isText(value.priority))
    return fail(400, "Revisá las promesas y el cambio prioritario del dictamen.");
  const promises: Record<string, string> = {};
  for (const { opening } of read) {
    const promise = value.promises[opening];
    if (!isText(promise)) return fail(400, `Falta la promesa de la apertura ${opening}.`);
    promises[opening] = promise.trim();
  }
  return { promises, priority: value.priority.trim() };
}

function checkedNotes(sent: Record<string, unknown>, read: readonly ScriptVersion[]): ReadingNotes {
  const { observations, impressions, blind, missing } = sent;
  if (!Array.isArray(observations) || observations.length > MAX_OBSERVATIONS)
    return fail(
      400,
      `Faltan las observaciones de la lectura, hasta ${MAX_OBSERVATIONS}. Si no hubo, va una lista vacía.`,
    );
  if (
    !Array.isArray(missing) ||
    missing.length > MAX_CRITERIA ||
    !missing.every((name): name is string => typeof name === "string" && CRITERION.test(name))
  )
    return fail(400, "Indicá qué criterios quedaron sin nota. Si no falta ninguno, va una lista vacía.");
  if (typeof blind !== "boolean" || !isPlainObject(impressions))
    return fail(400, "Falta la primera impresión y si se leyó sin conocer el guion.");
  const checked: Record<string, FirstImpression> = {};
  for (const { opening } of read) {
    const { understood, expects, leave } = isPlainObject(impressions[opening]) ? impressions[opening] : {};
    if (!isText(understood) || !isText(expects) || !isText(leave))
      return fail(400, `Falta la primera impresión de la apertura ${opening}.`);
    checked[opening] = { understood, expects, leave };
  }
  const guidance = checkedGuidance(sent.guidance, read);
  return {
    ...(guidance ? { guidance } : {}),
    observations: observations.map((observation: unknown) => checkedObservation(observation, read)),
    impressions: checked,
    blind,
    missing,
  };
}

/** What a reading says, before knowing when and over which revision. */
type UnsavedVerdict = Omit<ScriptVerdict, "id" | "at" | "readAt" | "revision">;

/** When it was read, as the page writes dates, or null when the kit did not say it. @throws a 400 for another thing. */
export function readAtOf(body: unknown): string | null {
  const sent = isPlainObject(body) ? body.readAt : undefined;
  if (sent === undefined) return null;
  const time = typeof sent === "string" ? Date.parse(sent) : Number.NaN;
  return Number.isNaN(time) ? fail(400, "La fecha de la lectura no es válida.") : new Date(time).toISOString();
}

/** The verdict as it was sent, over the versions of the text it read. @throws a 400 for a wrong field, a 409 for another version. */
export function checkedVerdict(body: unknown, versions: readonly ScriptVersion[], text: Script): UnsavedVerdict {
  const sent = isPlainObject(body) ? body : {};
  const decision = VERDICT_DECISIONS.find((known) => known === sent.decision);
  const { fingerprint, score, best } = sent;
  if (!decision) return fail(400, `El dictamen tiene que ser ${VERDICT_DECISIONS.join(", ")}.`);
  if (typeof fingerprint !== "string" || !fingerprint.trim() || fingerprint.length > MAX_FINGERPRINT_LENGTH)
    return fail(400, "Falta la huella de la versión que se leyó.");
  const evidence = sent.evidence ?? null;
  if (evidence !== null && !(typeof evidence === "string" && evidence.length <= MAX_FINGERPRINT_LENGTH))
    return fail(400, "La huella de la evidencia no es válida.");
  const rubric = sent.rubric ?? null;
  if (rubric !== null && !(typeof rubric === "string" && rubric.trim() && rubric.length <= MAX_FINGERPRINT_LENGTH))
    return fail(400, "La identificación de la rúbrica no es válida.");
  if (score !== null && !(typeof score === "number" && score >= 0 && score <= TOP_SCORE))
    return fail(400, `La nota va de 0 a ${TOP_SCORE}, o null si queda pendiente.`);
  const basis = readingBasisOf(sent.basis);
  const named = Array.isArray(sent.versions) ? sent.versions.filter(isPlainObject) : [];
  const read = named.map(({ opening, id }) => {
    const version = versions.find((known) => known.opening === opening);
    return version && version.id === id ? version : fail(409, ANOTHER_VERSION);
  });
  if (!read.length || new Set(read.map(({ opening }) => opening)).size !== read.length)
    return fail(400, "Indicá una vez cada apertura que se leyó.");
  if (best !== null && !read.some(({ opening }) => opening === best))
    return fail(400, "La mejor apertura tiene que ser una de las que se leyeron.");
  const content = contentOf("scripts", text);
  const notes = { ...checkedNotes(sent, read), ...checkedInterest(sent, read, content) };
  if (isShortText(text.forma) && notes.observations.some(({ intervals }) => intervals && Object.keys(intervals).length))
    return fail(400, "Un texto corto no tiene intervalos de locución.");
  if (notes.observations.some((point) => !hasPassage(content, point)))
    return fail(400, "La frase de la observación no aparece en ese tramo de la versión que se leyó.");
  if ((score === null) !== notes.missing.length > 0)
    return fail(400, "Hay nota solo cuando se juzgaron todos los criterios. Si falta alguno, la nota queda en null.");
  if (isApproved(decision) && (notes.missing.length || notes.observations.some(blocksApproval)))
    return fail(400, "Para aprobar, resolvé los hallazgos que bloquean y completá los criterios sin nota.");
  const pace = Number(sent.pace);
  return {
    fingerprint,
    evidence,
    pace: Number.isFinite(pace) && pace > 0 ? pace : null,
    ...(basis ? { basis } : {}),
    decision,
    score,
    rubric,
    best: best as number | null,
    ...notes,
    versions: read,
  };
}

const readSet = (versions: readonly ScriptVersion[]) =>
  canonical(versions.map(({ opening, id }) => `${opening}:${id}`).sort());

/**
 * Keeps a verdict, with when it was read or, without it, when it arrived. Sending the same one again, also late, gives the one that is there and it does not become the last.
 *
 * @throws a 409 when that fingerprint already belongs to another set of versions of this script.
 */
export async function saveVerdict(
  env: Bindings,
  script: string,
  verdict: UnsavedVerdict,
  revision: number,
  readAt: string | null,
): Promise<ScriptVerdict> {
  const id = await contentId(verdict);
  const previous = await listVerdicts(env, script);
  const repeated = previous.find((known) => known.id === id);
  if (repeated) return repeated;
  // a check signs the whole set it read: one opening more, less or changed is another check
  const read = readSet(verdict.versions);
  if (previous.some((known) => known.fingerprint === verdict.fingerprint && readSet(known.versions) !== read))
    return fail(409, ANOTHER_VERSION);
  const at = new Date().toISOString();
  const saved: ScriptVerdict = { id, at, readAt: readAt && readAt < at ? readAt : at, revision, ...verdict };
  await env.VIDEOS.put(`${VERDICTS}${script}/${at}-${id}.json`, JSON.stringify(saved), {
    httpMetadata: { contentType: "application/json" },
  });
  return saved;
}

/** With the script gone for good, its verdicts too. */
export async function deleteVerdicts(env: Bindings, script: string): Promise<void> {
  for (const key of await verdictKeys(env, script)) await env.VIDEOS.delete(key);
}
