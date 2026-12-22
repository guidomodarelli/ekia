import { CheckCheck, Pencil } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Outcome, Results, Revision } from "../../../comun/outcomes.ts";
import { Button } from "../../../ui/button.tsx";
import { Dialog, Sheet } from "../../../ui/dialog.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { ApiError } from "../../api/api-client.ts";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../api-error-notice.tsx";
import { OutcomeForm } from "./outcome-form.tsx";
import { OutcomeView } from "./outcome-view.tsx";

/** Mount on demand. Editing pins a revision so a refresh cannot silently overwrite another save. */
export function OutcomeDialog({ vid, close, lite = false }: { vid: string; close: () => void; lite?: boolean }) {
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
  const [edit, setEdit] = useState<{ base: Revision | undefined } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [issue, setIssue] = useState("");
  const current = query.data?.history[0];
  const save = useMutation({
    mutationFn: (values: Outcome) =>
      api.call(endpoint.$put({ param: { vid }, json: { revision: edit?.base?.revision ?? 0, values } })),
    onSuccess: (entry) => {
      cache.setQueryData<Results>(queryKey, (previous) => ({
        history: [entry, ...(previous?.history ?? [])],
        comparable: [],
      }));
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
    if (cancel && current) {
      setDirty(false);
      setEdit(null);
      setIssue("");
    } else close();
  }
  const editing = edit !== null || !current;
  const conflict = editing && current && current.revision !== edit?.base?.revision;
  const panel = {
    open: true,
    title: "Resultados",
    description: "Los números que te muestra la red donde lo publicaste.",
    onOpenChange: (open: boolean) => {
      if (!open) void leave();
    },
  };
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
      {query.data ? (
        editing ? (
          <OutcomeForm
            initial={edit?.base?.values}
            pending={save.isPending}
            conflict={Boolean(conflict)}
            onEdit={() => {
              if (!edit) setEdit({ base: current });
              setDirty(true);
              setIssue("");
            }}
            onCancel={() => void leave(true)}
            onSave={(values) => {
              if (!conflict) save.mutate(values);
            }}
          >
            {issue ? (
              <p role="alert" className="text-destructive">
                {issue}
              </p>
            ) : null}
            {conflict ? (
              <div className="space-y-2">
                <p>Otra persona guardó estos resultados. Tus cambios siguen en el formulario.</p>
                <OutcomeView results={query.data} current={current} />
                <Button
                  variant="outline"
                  onClick={() => {
                    setEdit({ base: current });
                    setIssue("");
                  }}
                >
                  <CheckCheck aria-hidden="true" /> Usar mi versión
                </Button>
              </div>
            ) : null}
          </OutcomeForm>
        ) : (
          <>
            <OutcomeView results={query.data} current={current} />
            {save.isSuccess ? (
              <p role="status" className="text-sm">
                Resultados guardados.
              </p>
            ) : null}
            <Button onClick={() => setEdit({ base: current })}>
              <Pencil aria-hidden="true" /> Editar última medición
            </Button>
          </>
        )
      ) : null}
    </>
  );
  return lite ? (
    <Sheet {...panel} side="bottom">
      {content}
    </Sheet>
  ) : (
    <Dialog {...panel} size="wide">
      {content}
    </Dialog>
  );
}
