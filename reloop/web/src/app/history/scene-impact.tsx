/** The same picture check for a trial in the video and the chosen parts of a proposal. */
import type { ReactNode } from "react";
import type { SceneImpact } from "../../comun/scenes.ts";

const result: Record<SceneImpact["state"], string> = {
  ready: "Se puede reutilizar la vista.",
  stale: "Hay que actualizar la vista.",
  missing: "Falta crear la vista.",
  untimed: "Falta ubicar la frase en la voz.",
  removed: "Se quita esta escena.",
};

/** The total is the number of scenes after the change. Removed ones no longer count. */
export function SceneEffects({
  impact,
  total,
  children,
}: {
  impact: SceneImpact[];
  total: number;
  children?: ReactNode;
}) {
  const kept = total - impact.filter(({ state }) => state !== "removed").length;
  return (
    <section aria-label="Antes de guardar" className="my-2 grid gap-1.5 text-sm leading-snug [overflow-wrap:anywhere]">
      <strong>Antes de guardar</strong>
      {impact.length ? (
        <ul className="m-0 grid gap-1 pl-4">
          {impact.map(({ link, state, fields }) => (
            <li key={link}>
              «{link}»{fields.length ? ` (${fields.join(", ")})` : ""}. {result[state]}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0">Las vistas siguen igual.</p>
      )}
      {impact.length && kept > 0 ? (
        <p className="m-0 text-muted-foreground">
          {kept === 1 ? "La otra escena sigue igual." : `Las otras ${kept} escenas siguen igual.`}
        </p>
      ) : null}
      {children}
    </section>
  );
}
