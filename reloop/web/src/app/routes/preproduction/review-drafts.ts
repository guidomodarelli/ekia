import { automaticHookCard } from "../../../comun/script-review.ts";
import type { ScriptOptionMove } from "../../../server/storage/script-options.ts";
import type { Hook } from "../../../server/storage/preproduction.ts";
import { plainTextOf } from "./script-text.ts";

/** Keep a draft through a conflict reload in this tab only, never on a replacement phrase. */
export function readDraft(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch (error) {
    console.warn("PhraseReview:readDraft no se pudo recuperar el borrador de esta pestaña", error);
    return null;
  }
}

export function writeDraft(key: string, comment: string | null) {
  try {
    if (comment === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, comment);
  } catch (error) {
    console.warn("PhraseReview:writeDraft el comentario solo se conserva en la pantalla abierta", error);
  }
}

/** Keep wording-based drafts stable when distinct options change places. */
export function phraseDraftKey(
  scriptId: string,
  id: string,
  text: string,
  previousOptions: readonly string[],
  hooks: readonly Partial<Hook>[],
) {
  const wordingOf = (value: string) => (id.startsWith("closing") ? value : plainTextOf(value));
  const wording = wordingOf(text);
  // Las indicaciones distinguen tomas de igual texto incluso cuando el cambio llegó de otra pestaña.
  const directions = (index: number) => {
    const hook = id.startsWith("hook") ? hooks[index] : undefined;
    if (!hook) return "";
    // Cuando se vuelve a guardar, el servidor completa la placa vacía con el comienzo del gancho.
    const automatic = automaticHookCard(hook.dice ?? "");
    const plate = hook.placa === automatic ? "" : (hook.placa ?? "");
    return JSON.stringify([plate, hook.angulo ?? "", hook.tomas ?? [], hook.como_decirlo ?? ""]);
  };
  const signature = directions(previousOptions.length);
  const occurrence = previousOptions.filter(
    (option, index) => wordingOf(option) === wording && directions(index) === signature,
  ).length;
  // Hooks and closings move. Body lines have fixed positions and may repeat.
  const group = id.startsWith("body-") ? id : id.split("-")[0];
  return `script-review:${scriptId}:${group}:${signature}:${occurrence}:${wording}`;
}

/** Move only duplicate occurrences after a confirmed save. Read all sources before replacing any draft. */
export function movePhraseDrafts(
  scriptId: string,
  options: readonly string[],
  { group, from, to }: ScriptOptionMove,
  hooks: readonly Partial<Hook>[],
) {
  const keys = options.map((text, index) => phraseDraftKey(scriptId, group, text, options.slice(0, index), hooks));
  const order = keys.map((_, index) => index);
  order.splice(from, 1);
  order.splice(to, 0, from);
  const moved = order.map((index) => options[index]!);
  const nextHooks = group === "hook" ? order.map((index) => hooks[index]!) : hooks;
  const drafts = order.flatMap((source, index) => {
    const destination = phraseDraftKey(scriptId, group, moved[index]!, moved.slice(0, index), nextHooks);
    return keys[source] === destination ? [] : [{ destination, value: readDraft(keys[source]!) }];
  });
  for (const { destination, value } of drafts) writeDraft(destination, value);
}
