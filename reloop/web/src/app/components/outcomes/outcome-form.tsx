import { outcomeDecimal } from "./outcome-number.ts";
import { Save, X } from "lucide-react";
import { useState } from "react";
import { AutoGrowTextarea, TextInput } from "../../../ui/fields.tsx";
import { Button } from "../../../ui/button.tsx";
import {
  metrics,
  metricNames,
  contextFields,
  contextNames,
  validateOutcome,
  type Outcome,
} from "../../../comun/outcomes.ts";

function numberFrom(text: string) {
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

/** Blank metrics stay absent. Dashes preserve the positions of missing seconds. */
function readForm(form: HTMLFormElement) {
  const data = new FormData(form);
  const read = (key: string) => String(data.get(key) ?? "").trim();
  const values: Outcome = {
    campaign: read("campaign"),
    audience: read("audience"),
    from: read("from"),
    to: read("to"),
  };
  for (const key of metricNames) {
    const text = read(key);
    if (text) values[key] = numberFrom(text);
  }
  const currency = read("currency");
  if (currency) values.currency = currency.toUpperCase();
  const curve = read("retentionBySecond");
  if (curve)
    values.retentionBySecond = curve
      .split(/[;\n]/)
      .map((item) => (item.trim() === "-" ? null : numberFrom(item.trim())));
  return values;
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
        if (issue) setError(issue);
        else onSave(values);
      }}
    >
      <fieldset disabled={pending} className="grid min-w-0 gap-4 text-sm">
        <legend className="mb-2 text-base font-semibold">Contexto de publicación</legend>
        <div className="grid min-w-0 grid-cols-2 gap-3">
          {contextNames.map((key) => (
            <label key={key} className="grid min-w-0 gap-1.5">
              {contextFields[key]}
              <TextInput
                name={key}
                type={key === "from" || key === "to" ? "date" : "text"}
                required
                maxLength={100}
                defaultValue={initial?.[key]}
                className="min-w-0 w-full"
              />
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Usá los mismos nombres y fechas en las versiones que quieras comparar.
        </p>
        <div>
          <h3 className="text-base font-semibold">Mediciones</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Dejá en blanco lo que no mediste. Si el valor fue cero, escribí 0.
          </p>
        </div>
        <div className="grid grid-cols-2 items-end gap-3">
          {metricNames.map((key) => (
            <label key={key} className="grid min-w-0 gap-1.5">
              {metrics[key]}
              <TextInput
                name={key}
                inputMode={key === "shares" || key === "inquiries" ? "numeric" : "decimal"}
                defaultValue={initial?.[key] === undefined ? undefined : outcomeDecimal(initial[key])}
              />
            </label>
          ))}
          <label className="grid min-w-0 gap-1.5">
            Moneda
            <TextInput name="currency" maxLength={3} placeholder="ARS" defaultValue={initial?.currency} />
          </label>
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
