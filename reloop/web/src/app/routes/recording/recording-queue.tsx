/** The other pending scripts, offered when this one is complete. */
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptListQuery } from "../../api/queries/scripts.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { plainTextOf } from "../preproduction/script-text.ts";
import { recordingHref } from "./recording-links.ts";

/** Load the queue only when the person reaches it. Each destination restores its own progress. */
export function RecordingQueue({ id, lite }: { id: string; lite: boolean }) {
  const scripts = useQuery(scriptListQuery(useApi()));
  const navigate = useNavigate();
  if (scripts.isPending) return <p role="status">Buscando guiones pendientes…</p>;
  if (scripts.isError)
    return (
      <ApiErrorNotice
        title="No pude traer los otros guiones."
        error={scripts.error}
        onRetry={() => void scripts.refetch()}
      />
    );
  const pending =
    scripts.data.guiones?.filter((script) => script.id !== id && script.estado === SCRIPT_STATE.ready) ?? [];
  return pending.length ? (
    <ul className="grid gap-2">
      {pending.map((script, index) => (
        <li key={script.id}>
          <Button
            size="lg"
            variant={index === 0 ? "default" : "ghost"}
            className="h-auto w-full justify-start py-3 text-left whitespace-normal [overflow-wrap:anywhere]"
            onClick={() => void navigate({ href: recordingHref(script.id, lite), replace: true })}
          >
            <ArrowRight aria-hidden="true" />
            Seguir con {plainTextOf(script.titulo) || "Guion sin título"}
          </Button>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-muted-foreground">Ya grabaste todos los guiones pendientes.</p>
  );
}
