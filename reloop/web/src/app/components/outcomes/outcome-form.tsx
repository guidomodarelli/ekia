import { outcomeDecimal } from "./outcome-number.ts";
import { Save, X } from "lucide-react";
import { useState } from "react";
import { AutoGrowTextarea, TextInput } from "../../../ui/fields.tsx";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import {
  contextFields,
  contextNames,
  mainMetrics,
  metrics,
  metricNames,
  validateOutcome,
  type Metric,
  type Outcome,
} from "../../../comun/outcomes.ts";

function numberFrom(text: string) {
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

/** Blank fields stay absent. Dashes preserve the positions of missing seconds. */
function readForm(form: HTMLFormElement) {
  const data = new FormData(form);
  const read = (key: string) => String(data.get(key) ?? "").trim();
  const values: Outcome = {};
  for (const key of contextNames) if (read(key)) values[key] = read(key);
  for (const key of metricNames) if (read(key)) values[key] = numberFrom(read(key));
  if (read("currency")) values.currency = read("currency").toUpperCase();
  const curve = read("retentionBySecond");
  if (curve)
    values.retentionBySecond = curve
      .split(/[;\n]/)
      .map((item) => (item.trim() === "-" ? null : numberFrom(item.trim())));
  return values;
}

function MetricFields({ names, initial }: { names: Metric[]; initial: Outcome | undefined }) {
  return (
    <div className="grid grid-cols-2 items-end gap-3">
      {names.map((key) => (
        <label key={key} className="grid min-w-0 gap-1.5">
          {metrics[key]}
          <TextInput
            name={key}
            inputMode="decimal"
            defaultValue={initial?.[key] === undefined ? undefined : outcomeDecimal(initial[key])}
          />
        </label>
      ))}
    </div>
  );
}

/** What few people measure: what an ad cost, where the video ran and the curve. */
function ExtraFields({ initial }: { initial: Outcome | undefined }) {
  return (
    <>
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="grid min-w-0 gap-1.5">
          Moneda del costo
          <TextInput name="currency" maxLength={3} placeholder="ARS" defaultValue={initial?.currency} />
        </label>
        {contextNames.map((key) => (
          <label key={key} className="grid min-w-0 gap-1.5">
            {contextFields[key]}
            <TextInput
              name={key}
              type={key === "from" || key === "to" ? "date" : "text"}
              maxLength={100}
              defaultValue={initial?.[key]}
              className="min-w-0 w-full"
            />
          </label>
        ))}
      </div>
      <div>
        <label className="grid gap-1.5">
          Retención por segundo (%)
          <AutoGrowTextarea
            name="retentionBySecond"
            aria-describedby="curve-hint"
            className="min-h-16"
            placeholder="93; 84,5; -; 63"
            defaultValue={initial?.retentionBySecond
              ?.map((point) => (point === null ? "-" : outcomeDecimal(point)))
              .join("; ")}
          />
        </label>
        <p id="curve-hint" className="mt-1 text-xs text-muted-foreground">
          Desde el segundo 1, separá los porcentajes con punto y coma. Usá - donde falte un dato.
        </p>
      </div>
    </>
  );
}

/** Keep the user's original decimal spelling until the server accepts the revision. */
export function OutcomeForm({
  initial,
  pending,
  conflict,
  onEdit,
  onSave,
  onCancel,
  children,
}: {
  initial: Outcome | undefined;
  pending: boolean;
  conflict: boolean;
  onEdit: () => void;
  onSave: (values: Outcome) => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  // What is already known goes in sight; an empty form asks only for what every network shows first. Fixed while the
  // form is open: another person's save changes `initial`, and moving a field to the other group would empty it.
  const [shown] = useState(() => {
    const known = metricNames.filter((key) => initial?.[key] !== undefined);
    return known.length ? known : [...mainMetrics];
  });
  const folded = metricNames.filter((key) => !shown.includes(key));
  return (
    <form
      onInput={() => {
        setError("");
        onEdit();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const values = readForm(event.currentTarget);
        const issue = validateOutcome(values);
        if (issue) {
          setError(issue);
          setMore(true);
        } else onSave(values);
      }}
    >
      <fieldset disabled={pending} className="grid min-w-0 gap-4 text-sm">
        <p className="text-muted-foreground">Completá solo lo que tengas. Si el valor fue cero, escribí 0.</p>
        <MetricFields names={shown} initial={initial} />
        <Collapsible label="Más campos" open={more} onOpenChange={setMore} keepMounted>
          <div className="grid gap-4 pt-3">
            <MetricFields names={folded} initial={initial} />
            <ExtraFields initial={initial} />
          </div>
        </Collapsible>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
        {children}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            <X aria-hidden="true" /> Cancelar
          </Button>
          <Button type="submit" disabled={conflict}>
            <Save aria-hidden="true" /> {pending ? "Guardando…" : "Guardar resultados"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
