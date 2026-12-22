/** What Claude remembers and applies by itself. The person tells it in a request and forgets it here. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NotebookPen, Plus, Trash2 } from "lucide-react";
import type { Preference } from "../../../comun/production/workspace.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { keys, type ScreenProps } from "./data.ts";
import { address, LocalLink } from "./links.tsx";
import { useRemember } from "./use-remember.ts";

function Remembered({ rule }: { rule: Preference }) {
  const api = useApi();
  const cache = useQueryClient();
  const remember = useRemember();
  const forget = useMutation({
    mutationFn: () => api.call(api.rpc.api.production.preferences[":id"].$delete({ param: { id: rule.id } })),
    onSuccess: async () => {
      // This row is gone by the time someone undoes, and callbacks given to `mutate` do not outlive it.
      notify.undoable("Claude ya no lo va a aplicar.", () =>
        remember
          .mutateAsync({ id: rule.id, text: rule.text, source: rule.source })
          .then(undefined, (error: unknown) => void notify.error("No pude recuperarlo. " + reasonForPerson(error))),
      );
      await cache.invalidateQueries({ queryKey: keys.workspace });
    },
  });
  return (
    <li className="py-4">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{rule.text}</p>
          <p className="mt-1 text-sm text-muted-foreground">{rule.source}</p>
        </div>
        <IconButton
          label={"Olvidar «" + rule.text + "»"}
          icon={<Trash2 />}
          disabled={forget.isPending}
          onClick={() => forget.mutate()}
        />
      </div>
      {forget.error ? <ApiErrorNotice title="No pude olvidarlo. Sigue en la lista." error={forget.error} /> : null}
    </li>
  );
}

export default function Memory({ data, lite }: ScreenProps) {
  return (
    <div className="max-w-3xl">
      <h1 className="display-title text-4xl sm:text-5xl">Lo que Claude recuerda</h1>
      {data.preferences.length ? (
        <>
          <p className="mt-3 text-muted-foreground">
            Lo aplica en todos los pedidos. Para sumar algo, decíselo en un pedido: «esto hacelo siempre».
          </p>
          <ul className="mt-6 divide-y border-y">
            {data.preferences.map((rule) => (
              <Remembered key={rule.id} rule={rule} />
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          title="Todavía no hay nada para recordar"
          icon={<NotebookPen />}
          action={
            <Button asChild>
              <LocalLink href={address("create", lite)}>
                <Plus />
                Hacer un pedido
              </LocalLink>
            </Button>
          }
        >
          Cuando quieras que algo se repita, decíselo a Claude en un pedido: «esto hacelo siempre».
        </EmptyState>
      )}
    </div>
  );
}
