/** Warning shown wherever the production catalog was read only in part, so missing pieces do not look like nonexistent ones. */
import { RefreshCw } from "lucide-react";
import { Button } from "../../../ui/button.tsx";

/**
 * @param props.onRetry - Reads the catalog again.
 */
export function PartialCatalogNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      Faltan algunas piezas por leer.{" "}
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw />
        Reintentar
      </Button>
    </div>
  );
}
