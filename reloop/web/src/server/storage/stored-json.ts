/** One JSON object several devices write at the same time: each change is made over the newest one. */
import type { Bindings } from "../env.ts";

const WRITE_ATTEMPTS = 12;

export async function readJson<Value>(env: Bindings, key: string, empty: Value): Promise<Value> {
  const stored = await env.VIDEOS.get(key);
  return stored ? await stored.json<Value>() : empty;
}

/**
 * Changes the object of a key. `change` returns the same value to leave it as it is.
 *
 * @throws an error with the key when other writers win every attempt.
 */
export async function changeJson<Value>(
  env: Bindings,
  key: string,
  empty: Value,
  change: (value: Value) => Value,
): Promise<Value> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    const value = stored ? await stored.json<Value>() : empty;
    const next = change(value);
    if (next === value) return value;
    const written = await env.VIDEOS.put(key, JSON.stringify(next), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: stored ? { etagMatches: stored.etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return next;
  }
  throw new Error(
    `changeJson: no se pudo guardar ${key} después de ${WRITE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}
