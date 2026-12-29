/**
 * What this video teaches and what to try next: what was measured, what can be said with it, what else it could be and
 * one test, ready to keep or to change. The tests already chosen stay under it as they were written.
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, Save, X } from "lucide-react";
import {
  experimentFields,
  experimentLimit,
  experimentNames,
  experimentProblem,
  topics,
  type Evaluation,
  type Evaluations,
  type Experiment,
  type Finding,
  type SavedExperiment,
} from "../../../comun/evaluations.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../api-error-notice.tsx";

const day = new Intl.DateTimeFormat("es-AR", { dateStyle: "short" });
const either = new Intl.ListFormat("es", { type: "disjunction" });
const listed = new Intl.ListFormat("es", { type: "conjunction" });
/** Short: it is the name of a fold, also on a phone. */
const RESULTS: Record<Finding["result"], string> = {
  favorable: "a favor",
  unfavorable: "para mejorar",
  even: "dentro de lo habitual",
  unknown: "sin comprobar",
};
const BEFORE = {
  right: "Lo que se había dicho del guion antes de publicarlo acertó.",
  wrong: "Lo que se había dicho del guion antes de publicarlo no acertó.",
} as const;

function Test({ experiment }: { experiment: Experiment }) {
  return (
    <dl className="m-0 grid gap-x-3 gap-y-1 sm:grid-cols-[8rem_1fr]">
      {experimentNames.map((name) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{experimentFields[name]}</dt>
          <dd className="m-0 whitespace-pre-wrap">{experiment[name]}</dd>
        </div>
      ))}
    </dl>
  );
}

interface TestFormProps {
  vid: string;
  revision: number;
  finding: Finding;
  canSave: boolean;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
  onSaved: (saved: SavedExperiment) => void;
  /** There are other numbers now: what they say has to be read again. */
  onStale: () => void;
}

function TestForm({ vid, revision, finding, canSave, onDirty, onClose, onSaved, onStale }: TestFormProps) {
  const api = useApi();
  const errorId = useId();
  const [draft, setDraft] = useState(finding.experiment);
  const [tried, setTried] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api.call(
        api.rpc.api.evaluations[":vid"].$post({ param: { vid }, json: { ...draft, revision, topic: finding.topic } }),
      ),
    onSuccess: onSaved,
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) onStale();
    },
  });
  const missing = experimentProblem(draft);
  const problem = tried && missing ? missing : save.isError ? reasonForPerson(save.error) : "";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (canSave && !missing && !save.isPending) save.mutate();
      }}
    >
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
        {experimentNames.map((name) => (
          <label key={name} className="grid min-w-0 gap-1.5">
            {experimentFields[name]}
            <AutoGrowTextarea
              value={draft[name]}
              maxLength={experimentLimit}
              aria-describedby={errorId}
              onChange={(event) => {
                setDraft({ ...draft, [name]: event.currentTarget.value });
                save.reset();
                onDirty(true);
              }}
            />
          </label>
        ))}
        <p id={errorId} role="alert" className="m-0 text-destructive empty:hidden">
          {problem}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            <X aria-hidden="true" /> Cancelar
          </Button>
          <Button type="submit" disabled={!canSave} variant="outline">
            <Save aria-hidden="true" /> {save.isPending ? "Guardando…" : "Guardar prueba"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

function Saved({ experiment }: { experiment: SavedExperiment }) {
  const { at, topic, observation, conclusion } = experiment;
  return (
    <li className="grid gap-1 wrap-anywhere">
      <p className="m-0 text-xs text-muted-foreground">
        {topics[topic]} · anotada el {day.format(new Date(at))}
      </p>
      <Test experiment={experiment} />
      <p className="m-0 text-muted-foreground">
        Salió de esto: {observation} {conclusion}
      </p>
    </li>
  );
}

function OtherCuts({ cuts }: { cuts: Evaluation["otherCuts"] }) {
  if (!cuts.length) return null;
  return (
    <ul className="m-0 grid list-none gap-1 p-0 text-muted-foreground wrap-anywhere">
      {cuts.map(({ vid, title, changed, missing }) => (
        <li key={vid}>
          Del mismo guion también publicaste{" "}
          <a href={`/v/${vid}`} className="underline">
            {title}
          </a>
          .{" "}
          {changed.length
            ? `Cambió ${listed.format(changed)}.${changed.length > 1 ? " Con más de un cambio no se sabe cuál influyó." : ""}`
            : "No hay diferencias anotadas."}{" "}
          {missing.length ? `Faltan datos para comparar ${listed.format(missing)}.` : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The evaluation of the last measurement.
 *
 * @param props the video, the revision that was measured last (another one asks again) and what to do when there is a
 *   test written and not saved.
 */
export function EvaluationSection({
  vid,
  revision,
  onDirty,
}: {
  vid: string;
  revision: number;
  onDirty: (dirty: boolean) => void;
}) {
  const api = useApi();
  const cache = useQueryClient();
  const [closed, setClosed] = useState<string | null | undefined>(undefined);
  const [writing, setWriting] = useState<{ topic: Finding["topic"]; base: Evaluation } | null>(null);
  const [older, setOlder] = useState(false);
  const queryKey = ["video", vid, "evaluation", revision] as const;
  const query = useQuery({
    queryKey,
    queryFn: (): Promise<Evaluations> => api.call(api.rpc.api.evaluations[":vid"].$get({ param: { vid } })),
    gcTime: 0,
  });
  const { evaluation: latest, experiments = [] } = query.data ?? {};
  // Keep the edited topic mounted through a revision change, even if the new request fails.
  const missingTopic = writing && !latest?.findings.some(({ topic }) => topic === writing.topic);
  const evaluation = missingTopic ? writing.base : latest;
  // the first one is what to work on: it comes open
  const open = closed === undefined ? evaluation?.findings[0]?.topic : closed;
  const stop = () => {
    setWriting(null);
    onDirty(false);
  };
  return (
    <section aria-labelledby="evaluation-title" className="mt-6 grid gap-3 text-sm">
      <h3 id="evaluation-title" className="m-0 text-base font-medium">
        Qué probar ahora
      </h3>
      {query.isPending ? <p role="status">Leyendo qué dicen los números…</p> : null}
      {query.isError ? (
        <ApiErrorNotice title="No pude evaluar este video." error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {missingTopic && query.isSuccess ? (
        <p role="alert">Esta conclusión ya no aparece en la última medición. Copiá tu prueba antes de cancelar.</p>
      ) : null}
      {evaluation ? (
        <>
          <p className="m-0 text-muted-foreground">{evaluation.scope}</p>
          {evaluation.findings.map((finding) => (
            <Collapsible
              key={finding.topic}
              label={`${topics[finding.topic]} · ${RESULTS[finding.result]}`}
              open={open === finding.topic}
              onOpenChange={(opened) => setClosed(opened ? finding.topic : null)}
              keepMounted
            >
              <div className="grid gap-2 pt-1 pb-2 wrap-anywhere">
                <p className="m-0">{finding.observation}</p>
                <p className="m-0 font-medium">{finding.conclusion}</p>
                {finding.before ? <p className="m-0">{BEFORE[finding.before]}</p> : null}
                <p className="m-0 text-muted-foreground">También puede ser {either.format(finding.explanations)}.</p>
                {writing?.topic === finding.topic ? (
                  <TestForm
                    vid={vid}
                    revision={evaluation.revision}
                    canSave={!missingTopic}
                    finding={finding}
                    onDirty={onDirty}
                    onClose={stop}
                    onStale={() => void cache.invalidateQueries({ queryKey: ["video", vid, "outcomes"] })}
                    onSaved={(saved) => {
                      cache.setQueryData<Evaluations>(queryKey, (current) =>
                        current && !current.experiments.some(({ id }) => id === saved.id)
                          ? { ...current, experiments: [saved, ...current.experiments] }
                          : current,
                      );
                      setOlder(true);
                      stop();
                    }}
                  />
                ) : (
                  <>
                    <Test experiment={finding.experiment} />
                    <Button
                      variant="outline"
                      size="sm"
                      className="justify-self-start"
                      disabled={writing !== null}
                      onClick={() => {
                        setClosed(finding.topic);
                        setWriting({ topic: finding.topic, base: evaluation });
                      }}
                    >
                      <FlaskConical aria-hidden="true" /> Anotar esta prueba
                    </Button>
                  </>
                )}
              </div>
            </Collapsible>
          ))}
          <OtherCuts cuts={evaluation.otherCuts} />
        </>
      ) : null}
      {experiments.length ? (
        <Collapsible label={`Pruebas anotadas (${experiments.length})`} open={older} onOpenChange={setOlder}>
          <ul className="m-0 grid list-none gap-4 p-0 pt-2">
            {experiments.map((experiment) => (
              <Saved key={experiment.id} experiment={experiment} />
            ))}
          </ul>
        </Collapsible>
      ) : null}
    </section>
  );
}
