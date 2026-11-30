/** One line with whose Reloop this is, read from `/api/me` through TanStack Query. */
import { useQuery } from "@tanstack/react-query";
import { useApi } from "../../api/api-context.tsx";
import { ownerQuery } from "../../api/queries/owner.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";

/**
 * Shows «Reloop de <name>», or the error if Reloop did not answer.
 *
 * @returns the line.
 */
export function OwnerLine() {
  const api = useApi();
  const owner = useQuery(ownerQuery(api));
  if (owner.isPending) return <p className="mb-4 text-base">Leyendo tu Reloop…</p>;
  if (owner.isError)
    return (
      <ApiErrorNotice
        title="No se pudo leer quién usa Reloop."
        error={owner.error}
        onRetry={() => void owner.refetch()}
      />
    );
  return <p className="mb-4 text-base [overflow-wrap:anywhere]">Reloop de {owner.data.name}</p>;
}
