/** What a page that saves by itself says when Reloop took the last change. */
import { Check } from "lucide-react";

/**
 * «Guardado», quiet and beside what was edited. The region stays mounted so a screen reader hears it when it appears.
 *
 * @param props whether the last change is saved.
 * @returns the note.
 */
export function SavedNote({ saved }: { saved: boolean }) {
  return (
    <span role="status" className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      {saved ? (
        <>
          <Check aria-hidden="true" className="size-3.5" />
          Guardado
        </>
      ) : null}
    </span>
  );
}
