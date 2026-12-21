/** Reconcile two drafts in the browser. Never write a value until the person submits the reviewed form. */
import { useState } from "react";
import { GitMerge } from "lucide-react";
import { metrics } from "../../../comun/outcomes.ts";
import { briefFields } from "../../../comun/production/constants/brief.ts";
import type { Brief } from "../../../comun/production/workspace.ts";
import { Button } from "../../../ui/button.tsx";

export const fieldLabels = { ...briefFields, metric: "Medición", resources: "Material" };
type Field = keyof Brief;
const names = Object.keys(fieldLabels) as Field[];
const differs = (base: Brief, next: Brief, field: Field) => JSON.stringify(base[field]) !== JSON.stringify(next[field]);

/** Merge only disjoint changes automatically. Overlapping fields require a choice, including linked material. */
export function BriefChanges({
  base,
  draft,
  saved,
  assets,
  apply,
}: {
  base: Brief;
  draft: Brief;
  saved: Brief;
  assets: { key: string; title: string }[];
  apply: (merged: Brief) => void;
}) {
  const [choices, choose] = useState<Partial<Record<Field, "mine" | "saved">>>({});
  const incoming = names.filter((field) => differs(base, saved, field) && differs(draft, saved, field));
  const conflicts = incoming.filter((field) => differs(base, draft, field));
  const separate = incoming.filter((field) => !conflicts.includes(field));
  function caption(fields: Brief, field: Field) {
    if (field === "resources")
      return (
        fields.resources.map((key) => assets.find((asset) => asset.key === key)?.title ?? key).join(", ") ||
        "Sin material"
      );
    if (field === "metric") return fields.metric ? metrics[fields.metric] : "Sin medición";
    return fields[field] || "Vacío";
  }
  function combine() {
    const merged = { ...draft };
    for (const field of incoming) {
      if (!conflicts.includes(field) || choices[field] === "saved") Object.assign(merged, { [field]: saved[field] });
    }
    apply(merged);
  }
  return (
    <section className="space-y-3 border-y py-4 text-sm" aria-label="Revisar cambios">
      <p role="status" className="font-semibold">
        El proyecto cambió en otro dispositivo. Tu borrador sigue acá.
      </p>
      {separate.length ? (
        <div>
          <p>Estos cambios se pueden combinar con los tuyos.</p>
          <ul className="mt-2 space-y-1">
            {separate.map((field) => (
              <li key={field}>
                <strong>{fieldLabels[field]}</strong> · {caption(saved, field)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {conflicts.map((field) => (
        <fieldset key={field} className="grid min-w-0 gap-2 sm:grid-cols-2">
          <legend className="mb-2 font-medium">{fieldLabels[field]}</legend>
          {(["mine", "saved"] as const).map((option) => (
            <Button
              type="button"
              key={option}
              variant={choices[field] === option ? "secondary" : "outline"}
              aria-pressed={choices[field] === option}
              className="h-auto flex-col items-start py-2 text-left whitespace-pre-wrap"
              onClick={() => choose({ ...choices, [field]: option })}
            >
              <span className="font-medium">{option === "mine" ? "Conservar lo mío" : "Usar lo guardado"}</span>
              <span className="max-w-full font-normal wrap-anywhere">
                {caption(option === "mine" ? draft : saved, field)}
              </span>
            </Button>
          ))}
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={conflicts.some((field) => !choices[field])}
        onClick={combine}
      >
        <GitMerge />
        Combinar cambios
      </Button>
      <p className="text-muted-foreground">Podés revisar el resultado antes de guardar.</p>
    </section>
  );
}
