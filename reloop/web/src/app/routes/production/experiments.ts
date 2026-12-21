/** Compare observations only when both refer to exactly the same context and unit. */
import type { Asset } from "../../../comun/production/catalog.ts";
import type { Metric } from "../../../comun/production/workspace.ts";
import { metrics } from "../../../comun/outcomes.ts";
import type { Project } from "./project-model.ts";
const label = (value: string) => value.trim().toLocaleLowerCase("es");
/** Do not infer an owner from a folder or suggest a comparison across profiles in the global view. */
export function sharingProfile(source: Asset, projects: Project[]) {
  const profiles = new Map<string, Set<string>>();
  for (const project of projects) {
    if (!project.plan?.profile) continue;
    for (const asset of project.assets) {
      if (!asset.result) continue;
      const names = profiles.get(asset.key) ?? new Set<string>();
      names.add(label(project.plan.profile));
      profiles.set(asset.key, names);
    }
  }
  const owners = profiles.get(source.key);
  return (candidate: Asset) => {
    const others = profiles.get(candidate.key);
    if (!owners || !others) return !owners && !others;
    return owners.size === 1 && others.size === 1 && owners.has([...others][0]!);
  };
}

export function contrast(first: Asset, second: Asset, metric: Metric) {
  const before = first.result?.values;
  const after = second.result?.values;
  if (
    first.key === second.key ||
    !before ||
    !after ||
    before.from !== after.from ||
    before.to !== after.to ||
    label(before.audience) !== label(after.audience) ||
    label(before.campaign) !== label(after.campaign) ||
    (metric === "costPerCustomer" && (!before.currency || before.currency !== after.currency))
  )
    return null;
  const from = before[metric],
    to = after[metric];
  if (from == null || to == null) return null;
  const delta = to - from;
  return { from, to, delta, improved: metric === "costPerCustomer" ? delta < 0 : delta > 0 };
}
export function experimentRequest(first: Asset, second: Asset, metric: Metric) {
  const result = contrast(first, second, metric);
  const values = first.result?.values;
  if (!result || !values) return "";
  const unit = metric === "costPerCustomer" ? " " + values.currency : "";
  return [
    "Usá «" +
      first.title +
      "» como base. Prepará una variante para probar otro inicio. Mantené el cuerpo, el cierre, el público y el formato.",
    "Quiero medir " + metrics[metric] + " para " + values.audience + " en " + values.campaign + ".",
    "Del " +
      values.from +
      " al " +
      values.to +
      ", «" +
      first.title +
      "» registró " +
      result.from +
      unit +
      " y «" +
      second.title +
      "» registró " +
      result.to +
      unit +
      ".",
    "Es una observación. Todavía falta comprobar si cambiar el inicio influye en el resultado.",
  ].join(" ");
}
