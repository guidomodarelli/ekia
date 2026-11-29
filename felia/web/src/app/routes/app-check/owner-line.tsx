/** One line with whose Felia this is, read from `/api/me` through TanStack Query. */
import { useQuery } from "@tanstack/react-query";
import { useApi } from "../../api/api-context.tsx";
import { ownerQuery } from "../../api/queries/owner.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";

/**
 * Shows «Felia de <name>», or the error if Felia did not answer.
 *
 * @returns the line.
 */
export function OwnerLine() {
  const api = useApi();
  const owner = useQuery(ownerQuery(api));
  if (owner.isPending) return <p className="mb-4 text-base">Leyendo tu Felia…</p>;
  if (owner.isError)
    return (
      <ApiErrorNotice
        title="No se pudo leer quién usa Felia."
        error={owner.error}
        onRetry={() => void owner.refetch()}
      />
    );
  return <p className="mb-4 text-base [overflow-wrap:anywhere]">Felia de {owner.data.name}</p>;
}
