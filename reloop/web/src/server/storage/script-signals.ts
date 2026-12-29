/**
 * Where the signals of a script live (`comun/script-signals.ts` says what they are): one object for each version,
 * `preproduction/signals/<script>/<version>.json`. Checking that version again replaces only its own. Two openings
 * with the same words are one version, so inside there is a list for each opening.
 */
import type { ScriptSignal } from "../../comun/script-signals.ts";
import type { ScriptVersion } from "../../comun/script-verdicts.ts";
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import type { Script } from "./preproduction.ts";

const SIGNALS = "preproduction/signals/";
const MAX_SIGNALS = 40;
const MAX_TEXT_LENGTH = 2000;
const PLACE = /^(?:G|B[1-9]\d*|C)$/;
const OLDER_VERSION = "El guion cambió después de revisarlo. Las señales no se asociaron a la versión de ahora.";

const keyOf = (script: string, version: string) => `${SIGNALS}${script}/${version}.json`;
const isText = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= MAX_TEXT_LENGTH;

/** The signals as they were sent, each list with the live version it names. @throws a 400 or, for another text, a 409. */
export function checkedSignals(body: unknown, script: Script, versions: readonly ScriptVersion[]) {
  const sent = isPlainObject(body) ? body : {};
  if (!Number.isFinite(sent.editado_base)) return fail(400, "Falta la versión guardada del guion.");
  if (Math.abs(Number(sent.editado_base) - script.editado) > 1e-3) return fail(409, OLDER_VERSION);
  const named = Array.isArray(sent.versions) ? sent.versions.filter(isPlainObject) : [];
  if (!named.length) return fail(400, "Indicá las aperturas que se revisaron.");
  return named.map(({ opening, id, signals }) => {
    const version = versions.find((known) => known.opening === opening && known.id === id);
    if (!version) return fail(409, OLDER_VERSION);
    if (!Array.isArray(signals) || signals.length > MAX_SIGNALS)
      return fail(400, `Se pueden guardar hasta ${MAX_SIGNALS} señales por apertura.`);
    return {
      ...version,
      signals: signals.map((signal: unknown): ScriptSignal => {
        const { at, quote, reason, effect, alternative, against } = isPlainObject(signal) ? signal : {};
        if (
          !isText(at) ||
          !PLACE.test(at) ||
          !isText(quote) ||
          !isText(reason) ||
          !isText(effect) ||
          !isText(alternative)
        )
          return fail(400, "Cada señal necesita lugar, frase, motivo, efecto y alternativa.");
        if (against === undefined) return { at, quote, reason, effect, alternative };
        const compared = versions.find((known) => known.id === against && known.opening < version.opening);
        if (!compared) return fail(409, OLDER_VERSION);
        return { at, quote, reason, effect, alternative, against: compared.id };
      }),
    };
  });
}

export async function saveSignals(
  env: Bindings,
  script: string,
  checked: (ScriptVersion & { signals: ScriptSignal[] })[],
) {
  const versions = new Map<string, Record<number, ScriptSignal[]>>();
  for (const { id, opening, signals } of checked) versions.set(id, { ...versions.get(id), [opening]: signals });
  for (const [id, openings] of versions)
    await env.VIDEOS.put(keyOf(script, id), JSON.stringify(openings), {
      httpMetadata: { contentType: "application/json" },
    });
}

/** The signals of one version, or none when nobody checked those exact words. @param live the versions of now. */
export const signalsOf = async (...version: Parameters<typeof checkedSignalsOf>): Promise<ScriptSignal[]> =>
  (await checkedSignalsOf(...version)) ?? [];

/** The same, with null when nobody checked those exact words. */
export async function checkedSignalsOf(
  env: Bindings,
  script: string,
  { id: version, opening }: ScriptVersion,
  live: readonly ScriptVersion[],
): Promise<ScriptSignal[] | null> {
  const stored = await env.VIDEOS.get(keyOf(script, version));
  if (!stored) return null;
  const openings = await stored.json<Record<number, ScriptSignal[]>>();
  // the person can change the order of the openings
  const signals = openings[opening] ?? Object.values(openings)[0] ?? [];
  // a comparison names an earlier opening
  return signals.filter(
    ({ against }) => !against || live.some((other) => other.id === against && other.opening < opening),
  );
}

/** With the script gone for good, its signals too. */
export async function deleteSignals(env: Bindings, script: string): Promise<void> {
  let cursor: string | undefined;
  const keys: string[] = [];
  do {
    const page = await env.VIDEOS.list({ prefix: `${SIGNALS}${script}/`, ...(cursor ? { cursor } : {}) });
    keys.push(...page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  for (const key of keys) await env.VIDEOS.delete(key);
}
