/**
 * Where the verdicts of a script live (`comun/script-verdicts.ts` says what they are). Each one is an object written
 * once, `preproduction/verdicts/<script>/<instant>-<id>.json`: a later edit or a later reading never touches it.
 */
import { canonical } from "../../comun/document-diff.ts";
import {
  OBSERVATION_FIELDS,
  OBSERVATION_KINDS,
  VERDICT_DECISIONS,
  isApproved,
  type FirstImpression,
  type ReadingNotes,
  type ReadingObservation,
  type ScriptVerdict,
  type ScriptVerdicts,
  type ScriptVersion,
} from "../../comun/script-verdicts.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import type { Hook, Script } from "./preproduction.ts";
import { signalsOf } from "./script-signals.ts";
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
const OLDER_VERSION = "El guion cambió después de la lectura. El dictamen no se asoció a la versión de ahora.";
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
    contentId([script.cierre, script.cierre_tomas, script.cierre_como_decirlo]),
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

/** What the page shows when a script is opened: which versions were read as they are now, and with what result. */
export async function verdictsOf(env: Bindings, script: Script): Promise<ScriptVerdicts> {
  const [versions, verdicts] = await Promise.all([versionsOf(script), listVerdicts(env, script.id)]);
  return {
    editado: script.editado,
    versions: await Promise.all(
      versions.map(async (version) => {
        const signals = await signalsOf(env, script.id, version, versions);
        const found = verdicts.find((verdict) => verdict.versions.some((read) => read.id === version.id));
        if (!found) return { ...version, signals, verdict: null };
        const { versions: read, impressions, ...verdict } = found;
        // the person can change the order of the openings after the reading
        const { opening } =
          read.find((known) => known.id === version.id && known.opening === version.opening) ??
          read.find((known) => known.id === version.id)!;
        return {
          ...version,
          signals,
          verdict: {
            ...verdict,
            impression: impressions[opening] ?? null,
            observations: verdict.observations
              .filter((sent) => (sent.opening ?? opening) === opening)
              .map((sent) => (sent.opening ? { ...sent, opening: version.opening } : sent)),
          },
        };
      }),
    ),
    verdicts,
  };
}

const isText = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= MAX_TEXT_LENGTH;

function checkedObservation(value: unknown, read: readonly ScriptVersion[]): ReadingObservation {
  const sent = isPlainObject(value) ? value : {};
  const kind = OBSERVATION_KINDS.find((known) => known === sent.kind);
  const field = OBSERVATION_FIELDS.find((known) => known === sent.field);
  const { at, opening, quote, reason, fix } = sent;
  if (!kind || !field || !isText(at) || !PLACE.test(at) || !isText(quote) || !isText(reason) || !isText(fix))
    return fail(400, "Cada observación necesita lugar, frase, tipo, motivo y cambio.");
  const observation = { at, field, quote, kind, reason, fix };
  if (at !== "G")
    return opening === undefined ? observation : fail(400, "Solo una apertura lleva número. El resto es común.");
  const version = read.find((known) => known.opening === opening);
  return version
    ? { ...observation, opening: version.opening }
    : fail(400, "Cada observación de una apertura tiene que ser de una que se leyó.");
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
  return {
    observations: observations.map((observation: unknown) => checkedObservation(observation, read)),
    impressions: checked,
    blind,
    missing,
  };
}

/** The verdict as it was sent, over the live versions it names. @throws a 400 for a wrong field, a 409 for another version. */
export function checkedVerdict(
  body: unknown,
  script: Script,
  versions: readonly ScriptVersion[],
): Omit<ScriptVerdict, "id" | "at" | "revision"> {
  const sent = isPlainObject(body) ? body : {};
  const decision = VERDICT_DECISIONS.find((known) => known === sent.decision);
  const { fingerprint, score, best } = sent;
  if (!decision) return fail(400, `El dictamen tiene que ser ${VERDICT_DECISIONS.join(", ")}.`);
  if (typeof fingerprint !== "string" || !fingerprint.trim() || fingerprint.length > MAX_FINGERPRINT_LENGTH)
    return fail(400, "Falta la huella de la versión que se leyó.");
  const evidence = sent.evidence ?? null;
  if (evidence !== null && !(typeof evidence === "string" && evidence.length <= MAX_FINGERPRINT_LENGTH))
    return fail(400, "La huella de la evidencia no es válida.");
  if (score !== null && !(typeof score === "number" && score >= 0 && score <= TOP_SCORE))
    return fail(400, `La nota va de 0 a ${TOP_SCORE}, o null si queda pendiente.`);
  if (!Number.isFinite(sent.editado_base)) return fail(400, "Falta la versión guardada del guion.");
  if (Math.abs(Number(sent.editado_base) - script.editado) > 1e-3) return fail(409, OLDER_VERSION);
  const named = Array.isArray(sent.versions) ? sent.versions.filter(isPlainObject) : [];
  const read = named.map(({ opening, id }) => {
    const version = versions.find((known) => known.opening === opening);
    return version && version.id === id ? version : fail(409, ANOTHER_VERSION);
  });
  if (!read.length || new Set(read.map(({ opening }) => opening)).size !== read.length)
    return fail(400, "Indicá una vez cada apertura que se leyó.");
  if (best !== null && !read.some(({ opening }) => opening === best))
    return fail(400, "La mejor apertura tiene que ser una de las que se leyeron.");
  const notes = checkedNotes(sent, read);
  if ((score === null) !== notes.missing.length > 0)
    return fail(400, "Hay nota solo cuando se juzgaron todos los criterios. Si falta alguno, la nota queda en null.");
  if (isApproved(decision) && (notes.missing.length || notes.observations.some(({ kind }) => kind === "error")))
    return fail(400, "Una versión con un error comprobado o un criterio sin nota no se aprueba.");
  const pace = Number(sent.pace);
  return {
    fingerprint,
    evidence,
    pace: Number.isFinite(pace) && pace > 0 ? pace : null,
    decision,
    score,
    best: best as number | null,
    ...notes,
    versions: read,
  };
}

const readSet = (versions: readonly ScriptVersion[]) =>
  canonical(versions.map(({ opening, id }) => `${opening}:${id}`).sort());

/**
 * Keeps a verdict. Sending the same one again, also late, gives the one that is there and it does not become the last.
 *
 * @throws a 409 when that fingerprint already belongs to another set of versions of this script.
 */
export async function saveVerdict(
  env: Bindings,
  script: string,
  verdict: Omit<ScriptVerdict, "id" | "at" | "revision">,
  revision: number,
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
  const saved: ScriptVerdict = { id, at, revision, ...verdict };
  await env.VIDEOS.put(`${VERDICTS}${script}/${at}-${id}.json`, JSON.stringify(saved), {
    httpMetadata: { contentType: "application/json" },
  });
  return saved;
}

/** With the script gone for good, its verdicts too. */
export async function deleteVerdicts(env: Bindings, script: string): Promise<void> {
  for (const key of await verdictKeys(env, script)) await env.VIDEOS.delete(key);
}
