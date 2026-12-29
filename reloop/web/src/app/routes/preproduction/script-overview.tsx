/** Fast identification of a script in the editor and its library on both screen sizes.
 * @module script-overview
 */
import { useId, type ReactNode } from "react";
import { BookOpen, ChevronDown, Lightbulb, Smile, Tag } from "lucide-react";
import { cn } from "cn";
import { Badge, type BadgeProps } from "../../../ui/badge.tsx";
import { Button } from "../../../ui/button.tsx";
import type { ScriptState } from "../../../comun/script-review.ts";
import { intentLabel, isIntent, shapeLabel, type ScriptIntent } from "./script-intent-model.ts";
import { ScriptStatusBadge } from "./script-status.tsx";

const INTENT_STYLE = {
  educar: { icon: BookOpen, tone: "primary-light" },
  vender: { icon: Tag, tone: "success-light" },
  inspirar: { icon: Lightbulb, tone: "warning-light" },
  entretener: { icon: Smile, tone: "info-light" },
} as const satisfies Record<ScriptIntent, { icon: typeof BookOpen; tone: BadgeProps["variant"] }>;

interface IntentAndShape {
  intencion: string;
  forma: string;
}

/** Keeps the current status visible and collapses the reference material only when it cannot sit beside the script. */
export function ScriptAside({
  status,
  versions,
  intencion,
  forma,
  idea,
  children,
  expanded,
  setExpanded,
}: IntentAndShape & {
  status: ScriptState;
  versions: ReactNode;
  idea: string;
  children: ReactNode;
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
}) {
  const detailsId = useId();
  return (
    <aside
      aria-label="Resumen del guion"
      className="mt-2 min-w-0 self-start text-sm text-muted-foreground xl:sticky xl:top-[calc(61px+1rem)] xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:-mt-4 xl:max-h-[calc(100svh-61px-2rem)] xl:overflow-y-auto xl:border-l xl:border-border xl:pl-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-1">
        <ScriptStatusBadge state={status} />
        {versions}
        <Button
          variant="ghost"
          size="sm"
          className="xl:hidden"
          aria-controls={detailsId}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          Detalles del guion
          <ChevronDown
            aria-hidden="true"
            className={cn("transition-transform motion-reduce:transition-none", expanded && "rotate-180")}
          />
        </Button>
      </div>
      {!expanded ? (
        <ScriptOverview intencion={intencion} forma={forma} idea={idea} className="mt-2 xl:hidden [&_p]:line-clamp-2" />
      ) : null}
      <div id={detailsId} className={cn("mt-3 min-w-0 gap-4 xl:grid", expanded ? "grid" : "hidden")}>
        {children}
      </div>
    </aside>
  );
}

/** Renders only the decisions already made. Both badges are non-interactive inside a list button. */
export function ScriptTags({ intencion, forma }: IntentAndShape) {
  const style = isIntent(intencion) ? INTENT_STYLE[intencion] : null;
  const shape = shapeLabel(forma);
  if (!style && !shape) return null;
  return (
    <>
      {style ? (
        <Badge variant={style.tone} size="lg" title="Intención">
          <style.icon aria-hidden="true" />
          {intentLabel(intencion)}
        </Badge>
      ) : null}{" "}
      {shape ? (
        <Badge
          variant="outline"
          size="lg"
          title="Formato"
          className="h-auto min-h-5.5 max-w-full shrink text-left whitespace-normal"
        >
          {shape}
        </Badge>
      ) : null}
    </>
  );
}

/** Shows the idea alongside the decisions without adding a spoken line to the script. */
export function ScriptOverview({
  intencion,
  forma,
  idea,
  request,
  className,
}: IntentAndShape & {
  idea?: string;
  request?: string;
  className?: string;
}) {
  if (!isIntent(intencion) && !shapeLabel(forma) && !idea?.trim() && !request) return null;
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5", className)}>
      <ScriptTags intencion={intencion} forma={forma} />
      {request ? <span className="text-xs text-muted-foreground">{request}</span> : null}
      {idea?.trim() ? (
        <p className="m-0 w-full max-w-prose text-sm leading-normal text-muted-foreground [overflow-wrap:anywhere]">
          {idea}
        </p>
      ) : null}
    </div>
  );
}
