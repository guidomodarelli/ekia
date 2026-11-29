/** One line with whose Felia this is, read from `/api/me` through TanStack Query. */
import { useQuery } from "@tanstack/solid-query";
import { Match, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { ownerQuery } from "../../api/queries/owner.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import styles from "./app-check.module.css";

/**
 * Shows «Felia de <name>», or the error if Felia did not answer.
 *
 * @returns the line.
 */
export function OwnerLine(): JSX.Element {
  const api = useApi();
  const owner = useQuery(() => ownerQuery(api));
  return (
    <Switch>
      <Match when={owner.isPending}>
        <p class={styles.line}>Leyendo tu Felia…</p>
      </Match>
      <Match when={owner.isError}>
        <ApiErrorNotice title="No se pudo leer quién usa Felia." error={owner.error} onRetry={() => owner.refetch()} />
      </Match>
      <Match when={owner.isSuccess}>
        <p class={styles.line}>Felia de {owner.data?.name}</p>
      </Match>
    </Switch>
  );
}
