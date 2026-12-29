import { outcomeDecimal } from "./outcome-number.ts";
import { Save, X } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { AutoGrowTextarea, SelectField, TextInput } from "../../../ui/fields.tsx";
import { Button } from "../../../ui/button.tsx";
import { cn } from "cn";
import { Collapsible } from "../../../ui/collapsible.tsx";
import {
  basedMetrics,
  bases,
  commentKinds,
  commentNames,
  contextFields,
  contextNames,
  dayNames,
  distributions,
  mainMetrics,
  metrics,
  metricNames,
  missingReasons,
  originKinds,
  originMetrics,
  platforms,
  publicationContext,
  publicationOf,
  sources,
  validateOutcome,
  type Base,
  type ContextField,
  type Metric,
  type MissingReason,
  type Origin,
  type OriginMetric,
  type Outcome,
} from "../../../comun/outcomes.ts";

function numberFrom(text: string) {
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

type Missing = Partial<Record<Metric, MissingReason>>;
const optionsOf = (names: Record<string, string>, empty: string) => [
  { value: "", label: empty },
  ...Object.entries(names).map(([value, label]) => ({ value, label })),
];
const baseOptions = Object.entries(bases).map(([value, label]) => ({ value, label: "Sobre " + label }));
const lists: Partial<Record<ContextField, Record<string, string>>> = {
  platform: platforms,
  source: sources,
  distribution: distributions,
};
/** Where and when the numbers come from. The rest of the context stays folded. */
const mainContext: ContextField[] = ["platform", "account", "publishedAt", "capturedAt", "distribution"];
const foldedContext = contextNames.filter((key) => !mainContext.includes(key));

/**
 * Blank fields stay absent, and so does what is hidden: its fields only keep what was written in case it comes back.
 * Dashes preserve the positions of missing seconds.
 */
function readForm(form: HTMLFormElement, unavailable: Missing) {
  const data = new FormData(form);
  const read = (key: string) => String(data.get(key) ?? "").trim();
  const values: Outcome = {};
  for (const key of contextNames) if (read(key)) Object.assign(values, { [key]: read(key) });
  for (const key of metricNames) if (read(key) && !unavailable[key]) values[key] = numberFrom(read(key));
  if (values.comments) {
    for (const kind of commentNames) {
      const count = read("commentBreakdown." + kind);
      if (count) values.commentBreakdown = { ...values.commentBreakdown, [kind]: numberFrom(count) };
    }
  }
  for (const key of basedMetrics)
    if (values[key] !== undefined && read("base." + key))
      values.bases = { ...values.bases, [key]: read("base." + key) as Base };
  for (const key of originMetrics) {
    const kind = read(`origin.${key}.kind`) as Origin["kind"] | "";
    if (!values[key] || !kind) continue;
    const count = read(`origin.${key}.count`);
    values.origins = {
      ...values.origins,
      [key]: { kind, reference: read(`origin.${key}.reference`), count: count ? numberFrom(count) : values[key] },
    };
  }
  if (Object.keys(unavailable).length) values.unavailable = unavailable;
  if (read("currency")) values.currency = read("currency").toUpperCase();
  const curve = read("retentionBySecond");
  if (curve)
    values.retentionBySecond = curve
      .split(/[;\n]/)
      .map((item) => (item.trim() === "-" ? null : numberFrom(item.trim())));
  return values;
}

function MetricFields({
  names,
  initial,
  missing,
  onMissing,
}: {
  names: Metric[];
  initial: Outcome | undefined;
  missing: Missing;
  onMissing: (metric: Metric, reason: MissingReason | undefined) => void;
}) {
  return (
    <div className="grid grid-cols-2 items-end gap-3">
      {names.map((key) => (
        <Fragment key={key}>
          {missing[key] ? (
            <label className="grid min-w-0 gap-1.5">
              {metrics[key]}
              <SelectField
                className="w-full"
                value={missing[key]}
                options={optionsOf(missingReasons, "Tengo el número")}
                onValueChange={(reason) => onMissing(key, (reason || undefined) as MissingReason | undefined)}
              />
            </label>
          ) : null}
          <MetricInput name={key} initial={initial} hidden={!!missing[key]} />
        </Fragment>
      ))}
    </div>
  );
}

/** What happens outside the network counts for this video only with something that proves where it came from. */
function OriginFields({ name, initial, hidden }: { name: OriginMetric; initial: Origin | undefined; hidden: boolean }) {
  const label = metrics[name].toLowerCase();
  const [known, setKnown] = useState(!!initial);
  const proof = known ? "grid min-w-0 gap-1.5" : "hidden";
  return (
    <div className={hidden ? "hidden" : "grid gap-3"}>
      <label className="grid min-w-0 gap-1.5">
        Cómo sabés de dónde vinieron las {label}
        <SelectField
          className="w-full"
          name={`origin.${name}.kind`}
          defaultValue={initial?.kind ?? ""}
          onChange={(event) => setKnown(!!event.target.value)}
          options={optionsOf(originKinds, "No lo sé")}
        />
      </label>
      <label className={proof}>
        Referencia que lo prueba, sin datos personales
        <TextInput
          name={`origin.${name}.reference`}
          placeholder="El enlace, el código o el informe"
          defaultValue={initial?.reference}
        />
      </label>
      <label className={proof}>
        Cuántas {label} tienen ese origen
        <TextInput
          name={`origin.${name}.count`}
          inputMode="numeric"
          placeholder="Todas"
          defaultValue={initial?.count}
        />
      </label>
    </div>
  );
}

/** A number and, in the percentages that need it, what it is a part of. Hiding a field keeps what was written in it. */
function MetricInput({ name, initial, hidden }: { name: Metric; initial: Outcome | undefined; hidden: boolean }) {
  const based = basedMetrics.find((key) => key === name);
  const outside = originMetrics.find((key) => key === name);
  const [some, setSome] = useState(!!initial?.[name]);
  return (
    <div
      className={cn(
        hidden ? "hidden" : "grid min-w-0 gap-1.5",
        !hidden && (outside || name === "comments") && some && "col-span-2 gap-3",
      )}
    >
      <label className="grid min-w-0 gap-1.5">
        {metrics[name]}
        <TextInput
          name={name}
          inputMode="decimal"
          onChange={(event) => setSome(numberFrom(event.target.value.trim()) > 0)}
          defaultValue={initial?.[name] === undefined ? undefined : outcomeDecimal(initial[name])}
        />
      </label>
      {name === "comments" ? (
        <div className={some ? "grid min-w-0 grid-cols-2 items-end gap-3" : "hidden"}>
          {commentNames.map((kind) => (
            <label key={kind} className="grid min-w-0 gap-1.5">
              {commentKinds[kind]}
              <TextInput
                name={"commentBreakdown." + kind}
                inputMode="numeric"
                defaultValue={initial?.commentBreakdown?.[kind]}
              />
            </label>
          ))}
          <p className="col-span-2 text-xs text-muted-foreground">
            Completá solo lo que sepas. El resto queda sin clasificar.
          </p>
        </div>
      ) : null}
      {based ? (
        <SelectField
          className="w-full"
          name={"base." + based}
          aria-label={"Sobre qué se calcula " + metrics[based]}
          defaultValue={initial?.bases?.[based] ?? ""}
          options={[{ value: "", label: "¿Sobre qué?" }, ...baseOptions]}
        />
      ) : null}
      {outside ? <OriginFields name={outside} initial={initial?.origins?.[outside]} hidden={!some} /> : null}
    </div>
  );
}

function ContextInputs({ names, initial }: { names: ContextField[]; initial: Outcome | undefined }) {
  return (
    <div className="grid grid-cols-2 items-end gap-3">
      {names.map((key) => (
        <label key={key} className={cn("grid min-w-0 gap-1.5", key === "firstFrame" && "col-span-2")}>
          {contextFields[key]}
          {lists[key] ? (
            <SelectField
              className="w-full"
              name={key}
              defaultValue={initial?.[key] ?? ""}
              options={optionsOf(lists[key], "Sin indicar")}
            />
          ) : (
            <TextInput
              name={key}
              type={dayNames.some((day) => day === key) ? "date" : key === "publishedTime" ? "time" : "text"}
              defaultValue={initial?.[key]}
              className="min-w-0 w-full"
            />
          )}
        </label>
      ))}
    </div>
  );
}

/** What few people measure: what an ad cost, where the video ran and the curve. */
function ExtraFields({ initial }: { initial: Outcome | undefined }) {
  return (
    <>
      <label className="grid min-w-0 gap-1.5">
        Moneda del costo
        <TextInput name="currency" placeholder="ARS" defaultValue={initial?.currency} />
      </label>
      <ContextInputs names={foldedContext} initial={initial} />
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

/**
 * What came from the last measurement stays only while the form is about that same publication. Naming another one
 * empties it; going back brings it again. What the person wrote is never touched.
 */
function usePublicationInForm(inherited: Outcome | undefined) {
  const emptied = useRef(new Set<ContextField>());
  const [other, setOther] = useState(false);
  function follow(form: HTMLFormElement) {
    if (!inherited) return;
    const fields = publicationContext.flatMap((key) => {
      const field = form.elements.namedItem(key);
      return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? [{ key, field }] : [];
    });
    for (const { key, field } of fields) {
      // read again for each one: emptying the account changes what the link depends on
      const written = Object.fromEntries(
        fields
          .filter((item) => !emptied.current.has(item.key) || item.field.value)
          .map((item) => [item.key, item.field.value.trim()]),
      ) as Outcome;
      const belongs = publicationOf(inherited, written)[key] !== undefined;
      if (!belongs && inherited[key] && field.value === inherited[key] && !emptied.current.has(key)) {
        field.value = "";
        emptied.current.add(key);
      } else if (belongs && emptied.current.has(key)) {
        if (!field.value) field.value = inherited[key] ?? "";
        emptied.current.delete(key);
      }
    }
    setOther(emptied.current.size > 0);
  }
  return { other, follow };
}

/** Keep the user's original decimal spelling until the server accepts the revision. */
export function OutcomeForm({
  initial,
  inherited,
  pending,
  conflict,
  onEdit,
  onSave,
  onCancel,
  children,
}: {
  initial: Outcome | undefined;
  /** The publication it started from, when this is another measurement and not a correction. */
  inherited?: Outcome | undefined;
  pending: boolean;
  conflict: boolean;
  onEdit: () => void;
  onSave: (values: Outcome) => void;
  /** Back to the last measurement; without one, closing the dialog is enough. */
  onCancel: (() => void) | undefined;
  children: React.ReactNode;
}) {
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [missing, setMissing] = useState<Missing>(initial?.unavailable ?? {});
  const publication = usePublicationInForm(inherited);
  function changeMissing(metric: Metric, reason: MissingReason | undefined) {
    const next = { ...missing };
    if (reason) next[metric] = reason;
    else delete next[metric];
    setMissing(next);
    setError("");
    onEdit();
  }
  // What is already known goes in sight; an empty form asks only for what every network shows first. Fixed while the
  // form is open: another person's save changes `initial`, and moving a field to the other group would empty it.
  const [shown] = useState(() => {
    const known = metricNames.filter(
      (key) => initial?.[key] !== undefined || initial?.unavailable?.[key] !== undefined,
    );
    return known.length ? known : [...mainMetrics];
  });
  const folded = metricNames.filter((key) => !shown.includes(key));
  return (
    <form
      onInput={(event) => {
        publication.follow(event.currentTarget);
        setError("");
        onEdit();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const values = readForm(event.currentTarget, missing);
        const issue = validateOutcome(values);
        if (issue) {
          setError(issue);
          setMore(true);
        } else onSave(values);
      }}
    >
      <fieldset disabled={pending} className="grid min-w-0 gap-4 text-sm">
        <ContextInputs names={mainContext} initial={initial} />
        {publication.other ? (
          <p role="status" className="text-muted-foreground">
            Es otra publicación: vacié el enlace y las fechas de la anterior.
          </p>
        ) : null}
        <MetricFields names={shown} initial={initial} missing={missing} onMissing={changeMissing} />
        <Collapsible label="Más campos" open={more} onOpenChange={setMore} keepMounted>
          <div className="grid gap-4 pt-3">
            <MetricFields names={folded} initial={initial} missing={missing} onMissing={changeMissing} />
            <label className="grid min-w-0 gap-1.5">
              ¿La red no te muestra alguno?
              <SelectField
                className="w-full"
                value=""
                onValueChange={(key) => changeMissing(key as Metric, "noAccess")}
                options={[
                  { value: "", label: "Elegí cuál y después el motivo" },
                  ...metricNames.filter((key) => !missing[key]).map((key) => ({ value: key, label: metrics[key] })),
                ]}
              />
            </label>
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
          {onCancel ? (
            <Button variant="ghost" onClick={onCancel}>
              <X aria-hidden="true" /> Cancelar
            </Button>
          ) : null}
          <Button type="submit" disabled={conflict}>
            <Save aria-hidden="true" /> {pending ? "Guardando…" : "Guardar resultados"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
