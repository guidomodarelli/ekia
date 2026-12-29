/** La lectura sale del resultado del servidor, con las decisiones parciales ya aplicadas. */
import { useState, type ReactNode } from "react";
import type { DocumentDiff } from "../../comun/document-diff.ts";
import type { DocumentPieces } from "../../comun/document-pieces.ts";
import { Collapsible } from "../../ui/collapsible.tsx";
import { Words } from "./version-comparison.tsx";

export function ScriptPreview({
  enabled,
  result,
  diff,
  children,
}: {
  enabled: boolean;
  result: DocumentPieces;
  diff: DocumentDiff;
  children: ReactNode;
}) {
  const otherChanges =
    diff.fields.length > 0 || diff.lists.some((list) => list.passages.some((change) => change.extras.length > 0));
  const [open, setOpen] = useState(otherChanges);
  if (!enabled) return children;
  const { openings = [], lines = [], closings = [], description = [] } = result.lists;
  const spoken = [openings[0], ...lines, closings[0]];
  const alternatives = openings.length > 1 || closings.length > 1;

  return (
    <>
      <article
        aria-label="Guion para leer"
        className="my-6 max-w-[62ch] space-y-4 text-[17px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        {spoken.map((piece, index) =>
          piece?.text ? (
            <p key={index} className={index === 0 ? "font-semibold" : undefined}>
              <Words runs={[{ kind: "same", text: piece.text }]} />
            </p>
          ) : null,
        )}
      </article>
      {alternatives ? (
        <p className="text-sm text-muted-foreground">También se guardan las variantes de gancho o cierre.</p>
      ) : null}
      {description.length ? (
        <section aria-label="Descripción de la publicación" className="my-5 max-w-[65ch]">
          <h4 className="mb-2 text-sm font-medium">Descripción de la publicación</h4>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            <Words runs={description.map(({ text }) => ({ kind: "same", text }))} />
          </p>
        </section>
      ) : null}
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        label={otherChanges ? "Revisar cambios y otros datos" : "Comparar con el guion actual"}
      >
        {children}
      </Collapsible>
    </>
  );
}
