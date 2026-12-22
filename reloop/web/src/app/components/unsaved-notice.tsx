/** What a page that saves by itself says while something on it was not taken by Reloop, with the way to send it again. */
import { RotateCw } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { Notice } from "../../ui/notice.tsx";

/**
 * The notice of what is still not saved.
 *
 * @param props what sends it again and, optionally, the classes of its place.
 * @returns the notice.
 */
export function UnsavedNotice({ onRetry, className }: { onRetry: () => void; className?: string }) {
  return (
    <Notice
      tone="warning"
      title="Esto todavía no se guardó. Lo que escribiste sigue acá."
      {...(className ? { className } : {})}
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          Guardar de nuevo
        </Button>
      }
    />
  );
}
