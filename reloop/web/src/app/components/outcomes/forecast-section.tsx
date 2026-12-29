/**
 * What is expected of a video, written down before looking at how it did, and which opening of which script it is.
 * It sits over the numbers because that is the moment: once they are there, what is written says it came afterwards.
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil, Save, X } from "lucide-react";
import {
  forecastFields,
  forecastLimits,
  type ForecastNotes,
  type Forecast,
  type ForecastRequest,
  type Forecasts,
} from "../../../comun/forecasts.ts";
import { AutoGrowTextarea, SelectField } from "../../../ui/fields.tsx";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { ResponsivePanel } from "../../../ui/dialog.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { useApi } from "../../api/api-context.tsx";
import { scriptListQuery, scriptQuery, type Script } from "../../api/queries/scripts.ts";
import { plainTextOf } from "../../routes/preproduction/script-text.ts";
import { scriptHash } from "../../routes/preproduction/script-view.ts";
import { DECISION_LABELS } from "../../routes/preproduction/version-verdict.tsx";
import { ApiErrorNotice, reasonForPerson } from "../api-error-notice.tsx";

const day = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });
const HEARD = "";
/** The opening that was picked is not in the script any more. */
const MOVED = "moved";

/** Which version this cut is, and whether somebody had read it. */
function versionLine({ opening, revision, reading }: Forecast): string {
  const read = reading ? DECISION_LABELS[reading.decision] : "nadie había leído esta versión";
  return [`Gancho ${opening}`, `V${revision} del guion`, read].join(" · ");
}

function SavedForecast({ forecast }: { forecast: Forecast }) {
  const [expanded, setExpanded] = useState(false);
  const notes = forecastFields.filter(({ key }) => forecast[key]);
  const { at, retrospective, hypothesis, risk, hook, heard, opening, script, title } = forecast;
  return (
    <div className="grid gap-1.5 text-sm wrap-anywhere">
      <p className="text-xs text-muted-foreground">
        {retrospective
          ? `Análisis retrospectivo · ya se conocían los números el ${day.format(new Date(at))}`
          : `Previsión · anotada el ${day.format(new Date(at))}, antes de ver los números`}
      </p>
      <p className="whitespace-pre-wrap">{hypothesis}</p>
      {risk ? (
        <p className="whitespace-pre-wrap text-muted-foreground">
          Puede perder gente{risk.quote ? ` en «${risk.quote}»` : ""}: {risk.reason}
        </p>
      ) : null}
      <p className="text-muted-foreground">
        «{plainTextOf(hook)}» · {versionLine(forecast)} ·{" "}
        <Link to="/preproduction" hash={scriptHash(script)} className="underline">
          {plainTextOf(title) || "Guion sin título"}
        </Link>
      </p>
      {notes.length ? (
        <Collapsible label="Notas de la evaluación" open={expanded} onOpenChange={setExpanded}>
          <dl className="grid gap-2">
            {notes.map(({ key, label }) => (
              <div key={key}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="whitespace-pre-wrap">{forecast[key]}</dd>
              </div>
            ))}
          </dl>
        </Collapsible>
      ) : null}
      {heard === null ? (
        <p className="text-muted-foreground">No pude confirmar en la transcripción que el video abra con ese gancho.</p>
      ) : heard !== opening ? (
        <p role="alert">
          En el video se escucha el gancho {heard}, no el {opening}. Revisá si subiste ese corte.
        </p>
      ) : null}
    </div>
  );
}

const openingsOf = (script: Script | undefined, choices?: string[]) =>
  (choices ?? (script ? [script.ganchos[0], ...(script.variantes ?? [])].map((hook) => hook.dice) : [])).flatMap(
    (words, index) => {
      const text = plainTextOf(words);
      return text ? [{ value: String(index + 1), label: `Gancho ${index + 1} · ${text}` }] : [];
    },
  );

interface ForecastFormProps {
  blind?: boolean;
  vid: string;
  published: boolean;
  /** Reloop has its numbers. Until then, only the person knows whether they saw them. */
  known: boolean;
  last: Forecast | undefined;
  onDirty: (dirty: boolean) => void;
  onClose: (() => void) | undefined;
  onSaved: (saved: Forecast) => void;
}

function ForecastForm({ blind = false, vid, published, known, last, onDirty, onClose, onSaved }: ForecastFormProps) {
  const api = useApi();
  const errorId = useId();
  const scripts = useQuery({ ...scriptListQuery(api), enabled: !blind });
  const options = useQuery({
    queryKey: ["video", vid, "forecast-options"],
    queryFn: () => api.call(api.rpc.api.preproduction["forecast-options"][":vid"].$get({ param: { vid } })),
    enabled: blind,
    gcTime: 0,
  });
  const catalog = blind ? options : scripts;
  const [picked, setPicked] = useState<string | null>(null);
  // the option as it was read: its number alone would point at another opening once the script changes
  const [opening, setOpening] = useState<{ value: string; label: string } | null>(null);
  const [hypothesis, setHypothesis] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [notes, setNotes] = useState<ForecastNotes>({});
  const [reason, setReason] = useState("");
  const [quote, setQuote] = useState("");
  // one that is not out has no numbers to see, but Reloop may not know that it is
  const [seen, setSeen] = useState(published ? "" : "no");
  const [more, setMore] = useState(false);
  const list = blind ? (options.data ?? []) : (scripts.data?.guiones ?? []);
  const recorded = list.filter((item) => ("recorded" in item ? item.recorded : item.recording?.videoIds.includes(vid)));
  const scriptId = picked ?? last?.script ?? (recorded.length === 1 ? recorded[0]!.id : "");
  const script = useQuery({ ...scriptQuery(api, scriptId), enabled: !blind && scriptId !== "" });
  const blindScript = options.data?.find((item) => item.id === scriptId);
  const selected = blind ? blindScript : script.data;
  const save = useMutation({
    mutationFn: (json: ForecastRequest) => api.call(api.rpc.api.forecasts[":vid"].$post({ param: { vid }, json })),
    onSuccess: onSaved,
    // the script changed meanwhile: its openings come again and what was written stays
    onError: () => void (blind ? options.refetch() : script.refetch()),
  });
  const openings = openingsOf(blind ? undefined : script.data, blind ? blindScript?.openings : undefined);
  const moved = opening !== null && !openings.some(({ label }) => label === opening.label);
  const missing = !scriptId
    ? "Elegí el guion de este video."
    : selected && moved
      ? "El guion cambió. Elegí de nuevo la apertura de este video."
      : !hypothesis.trim()
        ? "Contá qué esperás que pase."
        : !known && !seen
          ? "Indicá si ya viste los números."
          : quote.trim() && !reason.trim()
            ? "Contá por qué puede perder gente en esa frase."
            : "";
  const [tried, setTried] = useState(false);
  const problem = tried && missing ? missing : save.isError ? reasonForPerson(save.error) : "";
  if (catalog.isError && !catalog.data)
    return (
      <ApiErrorNotice title="No pude traer los guiones." error={catalog.error} onRetry={() => void catalog.refetch()} />
    );
  return (
    <form
      onInput={() => {
        save.reset();
        onDirty(true);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (missing || save.isPending || !selected) return;
        save.mutate({
          script: scriptId,
          editado_base: selected.editado,
          ...(opening ? { opening: Number(opening.value) } : {}),
          hypothesis,
          ...Object.fromEntries(Object.entries(notes).filter(([, text]) => text.trim())),
          ...(reason.trim() ? { risk: { reason, ...(quote.trim() ? { quote } : {}) } } : {}),
          ...(known ? {} : { seen: seen === "yes" }),
        });
      }}
    >
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-3 text-sm">
        <label className="grid min-w-0 gap-1.5">
          ¿Qué esperás que pase y por qué?
          <AutoGrowTextarea
            value={hypothesis}
            maxLength={forecastLimits.hypothesis}
            aria-describedby={errorId}
            placeholder="La mayoría sigue hasta la prueba, porque el gancho muestra el error antes de explicarlo."
            onChange={(event) => setHypothesis(event.currentTarget.value)}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5">
            Guion
            <SelectField
              className="w-full"
              value={scriptId}
              disabled={catalog.isPending}
              onValueChange={(id) => {
                setPicked(id);
                setOpening(null);
              }}
              options={[
                { value: "", label: catalog.isPending ? "Buscando guiones…" : "Elegí el guion", disabled: true },
                ...list.map((item) => ({ value: item.id, label: plainTextOf(item.titulo) || "Guion sin título" })),
              ]}
            />
          </label>
          <label className="grid min-w-0 gap-1.5">
            Apertura
            <SelectField
              className="w-full"
              value={moved ? MOVED : (opening?.value ?? HEARD)}
              disabled={!selected}
              onValueChange={(value) => setOpening(openings.find((option) => option.value === value) ?? null)}
              options={[
                ...(moved ? [{ value: MOVED, label: "Elegí de nuevo la apertura", disabled: true }] : []),
                { value: HEARD, label: "La que se escucha en el video" },
                ...openings,
              ]}
            />
          </label>
        </div>
        {known ? null : (
          <label className="grid min-w-0 gap-1.5">
            ¿Ya viste sus números?
            <SelectField
              className="w-full"
              value={seen}
              onValueChange={setSeen}
              options={[
                { value: "", label: "Elegí una respuesta", disabled: true },
                { value: "no", label: "Todavía no" },
                { value: "yes", label: "Sí, ya los vi" },
              ]}
            />
          </label>
        )}
        <Collapsible label="Lectura previa del video" open={detailsOpen} onOpenChange={setDetailsOpen} keepMounted>
          <div className="grid min-w-0 gap-3 pt-2 sm:grid-cols-2">
            {forecastFields.map(({ key, label, hint }) => (
              <label key={key} className="grid min-w-0 content-start gap-1.5">
                {label}
                <AutoGrowTextarea
                  value={notes[key] ?? ""}
                  maxLength={forecastLimits.detail}
                  placeholder={hint}
                  onChange={(event) => setNotes({ ...notes, [key]: event.currentTarget.value })}
                />
              </label>
            ))}
          </div>
        </Collapsible>
        <Collapsible label="Dónde puede perder gente" open={more} onOpenChange={setMore} keepMounted>
          <div className="grid gap-3 pt-2">
            <label className="grid min-w-0 gap-1.5">
              Frase o momento
              <AutoGrowTextarea
                value={quote}
                maxLength={forecastLimits.quote}
                onChange={(event) => setQuote(event.currentTarget.value)}
              />
            </label>
            <label className="grid min-w-0 gap-1.5">
              ¿Por qué?
              <AutoGrowTextarea
                value={reason}
                maxLength={forecastLimits.reason}
                onChange={(event) => setReason(event.currentTarget.value)}
              />
            </label>
          </div>
        </Collapsible>
        <p id={errorId} role="alert" className="text-destructive empty:hidden">
          {problem}
        </p>
        {!blind && script.isError ? (
          <ApiErrorNotice title="No pude abrir ese guion." error={script.error} onRetry={() => void script.refetch()} />
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          {onClose ? (
            <Button variant="ghost" onClick={onClose}>
              <X aria-hidden="true" /> Cancelar
            </Button>
          ) : null}
          <Button type="submit" variant="outline" disabled={scriptId !== "" && !selected}>
            <Save aria-hidden="true" /> {save.isPending ? "Guardando…" : "Guardar previsión"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

/**
 * The last forecast of the video, the ones before it folded, and the form to write another.
 *
 * @param props the video and what to do when there is something written and not saved.
 */
export function ForecastSection({
  vid,
  onDirty,
  onWriting,
}: {
  vid: string;
  onDirty: (dirty: boolean) => void;
  onWriting: (writing: boolean) => void;
}) {
  const api = useApi();
  const cache = useQueryClient();
  const [writing, setWriting] = useState(false);
  const [older, setOlder] = useState(false);
  /** The form was just closed: the keyboard goes back to the button that opened it. */
  const [returned, setReturned] = useState(false);
  const queryKey = ["video", vid, "forecasts"] as const;
  const forecasts = useQuery({
    queryKey,
    queryFn: (): Promise<Forecasts> => api.call(api.rpc.api.forecasts[":vid"].$get({ param: { vid } })),
  });
  if (forecasts.isPending) return <p role="status">Leyendo lo que esperabas…</p>;
  // a failed refresh keeps what is on screen: there may be a forecast half written
  if (!forecasts.data)
    return (
      <ApiErrorNotice
        title="No pude leer lo que esperabas de este video."
        error={forecasts.error}
        onRetry={() => void forecasts.refetch()}
      />
    );
  const { history, published, known } = forecasts.data;
  const [last, ...before] = history;
  const stop = () => {
    setWriting(false);
    onWriting(false);
    setReturned(true);
    onDirty(false);
  };
  return (
    <section aria-label="Lo que esperabas" className="grid gap-3 border-b border-border pb-4">
      {last && !writing ? <SavedForecast forecast={last} /> : null}
      {!writing && before.length ? (
        <Collapsible label={`Anteriores (${before.length})`} open={older} onOpenChange={setOlder}>
          <ul className="grid list-none gap-4 p-0 pt-2">
            {before.map((forecast) => (
              <li key={forecast.id}>
                <SavedForecast forecast={forecast} />
              </li>
            ))}
          </ul>
        </Collapsible>
      ) : null}
      {writing ? (
        <ForecastForm
          vid={vid}
          published={published}
          known={known}
          last={last}
          onDirty={onDirty}
          onClose={stop}
          onSaved={(saved) => {
            cache.setQueryData<Forecasts>(queryKey, (current) =>
              current && !current.history.some((item) => item.id === saved.id)
                ? { ...current, history: [saved, ...current.history] }
                : current,
            );
            stop();
            void cache.invalidateQueries({ queryKey: ["scripts", "cuts"] });
            void cache.invalidateQueries({ queryKey: ["video", vid, "moments"] });
            // the script says what the video is for, and that decides which ones it is compared with
            void cache.invalidateQueries({ queryKey: ["video", vid, "reference"] });
            void cache.invalidateQueries({ queryKey: ["video", vid, "evaluation"] });
          }}
        />
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 justify-self-start"
          autoFocus={returned}
          onClick={() => {
            setWriting(true);
            onWriting(true);
          }}
        >
          <Pencil aria-hidden="true" />
          {last ? "Anotar otra previsión" : known ? "Anotar un análisis retrospectivo" : "Anotar qué esperás"}
        </Button>
      )}
    </section>
  );
}

/** Permite fijar el juicio desde el video sin montar las consultas de Resultados. */
export function BlindForecast({ vid, close, reveal }: { vid: string; close: () => void; reveal: () => void }) {
  const [dirty, setDirty] = useState(false);
  const confirm = useConfirm();
  const cache = useQueryClient();
  useLeaveGuard({ settled: () => Promise.resolve(), hasUnsavedWork: () => dirty });
  async function leave() {
    if (
      !dirty ||
      (await confirm({
        title: "¿Descartar la previsión?",
        description: "Lo que escribiste todavía no se guardó.",
        confirmLabel: "Descartar",
        cancelLabel: "Seguir escribiendo",
      }))
    )
      close();
  }
  return (
    <ResponsivePanel
      open
      title="Evaluar a ciegas"
      description="Guardá tu lectura antes de ver los resultados y las opiniones anteriores. Si ya había métricas, la lectura queda como retrospectiva."
      onOpenChange={(open) => {
        if (!open) void leave();
      }}
    >
      <ForecastForm
        blind
        vid={vid}
        published
        known={false}
        last={undefined}
        onDirty={setDirty}
        onClose={() => void leave()}
        onSaved={() => {
          for (const key of ["forecasts", "moments", "reference", "evaluation"])
            void cache.invalidateQueries({ queryKey: ["video", vid, key] });
          void cache.invalidateQueries({ queryKey: ["scripts", "cuts"] });
          reveal();
        }}
      />
    </ResponsivePanel>
  );
}
