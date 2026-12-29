import { CheckCheck, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { publicationOf, withReading, type Outcome, type Results, type Revision } from "../../../comun/outcomes.ts";
import { localDay } from "../../lib/local-day.ts";
import { Button } from "../../../ui/button.tsx";
import { ResponsivePanel } from "../../../ui/dialog.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../api-error-notice.tsx";
import { canResume } from "../../../comun/production/jobs.ts";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { JobPanel } from "../../routes/production/job-panel.tsx";
import { CaptureDrop, CapturePreview, useCaptureReading } from "./outcome-capture.tsx";
import { OutcomeForm } from "./outcome-form.tsx";
import { OutcomeView } from "./outcome-view.tsx";

/** What is being edited. `base` is the revision it starts from; `job`, the reading the person is confirming. */
type Draft = { base: Revision | undefined; initial: Outcome | undefined; job?: string };

/** An empty form for numbers read today, of the publication that is already known. */
const freshReading = (known: Outcome | undefined): Outcome => ({
  ...publicationOf(known),
  capturedAt: localDay(),
  source: "typed",
});

/** Mount on demand. Editing pins a revision so a refresh cannot silently overwrite another save. */
export function OutcomeDialog({ vid, close }: { vid: string; close: () => void }) {
  const api = useApi();
  const cache = useQueryClient();
  const confirm = useConfirm();
  const endpoint = api.rpc.api.outcomes[":vid"];
  const queryKey = ["video", vid, "outcomes"] as const;
  const query = useQuery({
    queryKey,
    queryFn: (): Promise<Results> => api.call(endpoint.$get({ param: { vid } })),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [edit, setEdit] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [issue, setIssue] = useState("");
  const [dismissed, setDismissed] = useState("");
  const current = query.data?.history[0];
  const reading = useCaptureReading(vid);
  const settled = query.data?.history.some((entry) => entry.job === reading.job?.id) || dismissed === reading.job?.id;
  const job = settled ? undefined : reading.job;
  // What Claude read opens as a form to confirm. On the same days, the numbers the
  // screenshot does not show stay as they were; read another day, they are another measurement.
  const proposal: Draft | null =
    query.data && !edit && job?.state === "completed" && job.metrics
      ? {
          base: current,
          initial: withReading(
            current && { ...current.values, capturedAt: current.values.capturedAt ?? localDay(current.savedAt) },
            { source: "capture", capturedAt: localDay(job.createdAt), ...job.metrics },
          ),
          job: job.id,
        }
      : null;
  // Pin it on sight: accepting the numbers untouched must also notice a measurement saved meanwhile.
  if (proposal) setEdit(proposal);
  const draft = edit ?? proposal;
  const startCorrecting = () => setEdit({ base: current, initial: current?.values });
  const startMeasuring = () => setEdit({ base: current, initial: freshReading(current?.values) });
  const save = useMutation({
    mutationFn: (values: Outcome) =>
      api.call(
        endpoint.$put({
          param: { vid },
          json: { revision: draft?.base?.revision ?? 0, values, ...(draft?.job ? { job: draft.job } : {}) },
        }),
      ),
    onSuccess: (entry) => {
      cache.setQueryData<Results>(queryKey, (previous) => ({
        // a repeated reading answers the measurement that was already there
        history: previous?.history.some((item) => item.revision === entry.revision)
          ? previous.history.map((item) => (item.revision === entry.revision ? entry : item))
          : [entry, ...(previous?.history ?? [])],
        comparable: [],
      }));
      if (draft?.job) setDismissed(draft.job);
      setDirty(false);
      setEdit(null);
      setIssue("");
      void query.refetch();
    },
    onError: (error) => {
      setIssue(reasonForPerson(error));
      if (error instanceof ApiError && error.status === 409) void query.refetch();
    },
  });
  useLeaveGuard({ settled: () => Promise.resolve(), hasUnsavedWork: () => dirty || save.isPending });
  async function leave(cancel = false) {
    if (save.isPending) return;
    if (
      dirty &&
      !(await confirm({
        title: "¿Descartar los cambios?",
        description: "Los datos que editaste todavía no se guardaron.",
        confirmLabel: "Descartar",
        cancelLabel: "Seguir editando",
      }))
    )
      return;
    if (cancel) {
      if (draft?.job) setDismissed(draft.job);
      setDirty(false);
      setEdit(null);
      setIssue("");
    } else close();
  }
  const conflict = draft !== null && current && current.revision !== draft.base?.revision;
  const following = job && job.state !== "completed" && job.state !== "cancelled";
  const panel = {
    open: true,
    title: "Resultados",
    description: "Los números que te muestra la red donde lo publicaste.",
    onOpenChange: (open: boolean) => {
      if (!open) void leave();
    },
  };
  /** The other way to fill the numbers in: a screenshot Claude reads, or the reading in course. */
  const gathering = (
    <>
      {save.isSuccess ? (
        <p role="status" className="text-sm">
          Resultados guardados. El video ya cuenta como publicado.
        </p>
      ) : null}
      {reading.error ? (
        <ApiErrorNotice
          title="No pude ver si Claude está leyendo una captura."
          error={reading.error}
          onRetry={reading.retry}
        />
      ) : null}
      {following ? <JobPanel id={job.id} /> : null}
      {hasLocalWorkspace() && (!following || canResume(job.state)) ? <CaptureDrop vid={vid} /> : null}
    </>
  );
  const content = (
    <>
      {query.isPending ? <p role="status">Leyendo resultados…</p> : null}
      {query.isError ? (
        <ApiErrorNotice
          title="No se pudieron actualizar los resultados."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.data && !reading.loading ? (
        draft || !current ? (
          <div className="grid gap-4">
            {current || draft?.job ? null : gathering}
            <OutcomeForm
              key={draft?.job ?? "manual"}
              initial={draft?.initial ?? freshReading(undefined)}
              pending={save.isPending}
              conflict={Boolean(conflict)}
              onEdit={() => {
                // from here on the numbers are the person's: a reading that ends meanwhile does not replace them
                if (!edit) startMeasuring();
                setDirty(true);
                setIssue("");
              }}
              onCancel={current || draft?.job ? () => void leave(true) : undefined}
              onSave={(values) => {
                if (!conflict) save.mutate(values);
              }}
            >
              {job?.captures && draft?.job === job.id ? (
                <>
                  <p className="text-sm">Esto leyó Claude. Comparalo con la captura antes de guardar.</p>
                  <CapturePreview vid={vid} captures={job.captures} />
                </>
              ) : null}
              {issue ? (
                <p role="alert" className="text-destructive">
                  {issue}
                </p>
              ) : null}
              {draft && conflict ? (
                <div className="space-y-2">
                  <p>Otra persona guardó estos resultados. Tus cambios siguen en el formulario.</p>
                  <OutcomeView results={query.data} current={current} />
                  <Button
                    variant="outline"
                    onClick={() => {
                      setEdit({ ...draft, base: current });
                      setIssue("");
                    }}
                  >
                    <CheckCheck aria-hidden="true" /> Usar mi versión
                  </Button>
                </div>
              ) : null}
            </OutcomeForm>
          </div>
        ) : (
          <>
            <OutcomeView results={query.data} current={current} />
            {gathering}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={startMeasuring}>
                <Plus aria-hidden="true" /> Cargar otra medición
              </Button>
              <Button variant="ghost" onClick={startCorrecting}>
                <Pencil aria-hidden="true" /> Corregir la última
              </Button>
            </div>
          </>
        )
      ) : null}
    </>
  );
  return (
    <ResponsivePanel {...panel} desktop="wide">
      {content}
    </ResponsivePanel>
  );
}
