import { closingReviewId } from "../../comun/script-review.ts";
import { fail, isPlainObject } from "../http.ts";
import type { Hook, Script } from "./preproduction.ts";

/** Positions are zero-based within a group. Position zero is the version used for the reading. */
export interface ScriptOptionMove {
  group: "hook" | "closing";
  from: number;
  to: number;
}

/**
 * Moves the stored option as a unit, keeping shot directions and the identity of repeated phrases.
 * @param script - Private copy of the version matched by the route.
 * @param edit - A single versioned movement, never mixed with text changes.
 * @returns Previous and next phrase ids, including displaced options.
 * @throws HTTP 400 on an invalid or ambiguous movement.
 */
export function moveScriptOption(script: Script, edit: Record<string, unknown>): Map<string, string> {
  const move = edit.moveOption;
  if (
    !Number.isFinite(edit.editado_base) ||
    Object.keys(edit).some((field) => field !== "editado_base" && field !== "moveOption") ||
    !isPlainObject(move) ||
    (move.group !== "hook" && move.group !== "closing")
  )
    return fail(400, "Enviá solo el cambio de orden y la versión del guion.");

  const { group, from, to } = move;
  const count = 1 + (group === "hook" ? script.variantes.length : script.cierres_extra.length);
  const valid = (index: unknown): index is number =>
    typeof index === "number" && Number.isInteger(index) && index >= 0 && index < count;
  if (!valid(from) || !valid(to) || from === to)
    return fail(400, "Elegí otra posición dentro de las opciones disponibles.");
  const order = Array.from({ length: count }, (_, index) => index);
  order.splice(from, 1);
  order.splice(to, 0, from);
  if (group === "hook") {
    const hooks: Hook[] = [script.ganchos[0], ...script.variantes];
    const first = { ...hooks[order[0]!]! };
    if (!first.angulo) delete first.angulo;
    script.ganchos = [first];
    script.variantes = order.slice(1).map((index) => {
      const hook = hooks[index]!;
      return { ...hook, angulo: hook.angulo ?? "" };
    });
  } else {
    if (!script.cierre) return fail(400, "Completá el cierre principal antes de reordenar.");
    const closings = [script.cierre, ...script.cierres_extra];
    const shots = closings.map((_, index) =>
      index === 0 ? (script.cierre_tomas ?? []) : (script.cierres_extra_tomas?.[index - 1] ?? []),
    );
    script.cierre = closings[order[0]!]!;
    script.cierres_extra = order.slice(1).map((index) => closings[index]!);
    const [chosen, ...others] = order.map((index) => shots[index]!);
    if (chosen?.length) script.cierre_tomas = chosen;
    else delete script.cierre_tomas;
    if (others.some((take) => take.length)) script.cierres_extra_tomas = others;
    else delete script.cierres_extra_tomas;
  }
  const phraseId = (index: number) => (group === "hook" ? `hook-${index + 1}` : closingReviewId(index + 1));
  return new Map(order.map((oldIndex, newIndex) => [phraseId(oldIndex), phraseId(newIndex)]));
}
