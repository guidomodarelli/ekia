/** Fast identification of a script in the editor and its library on both screen sizes.
 * @module script-overview
 */
import { BookOpen, Lightbulb, Smile, Tag } from "lucide-react";
import { cn } from "cn";
import { Badge, type BadgeProps } from "../../../ui/badge.tsx";
import { intentLabel, isIntent, shapeLabel, type ScriptIntent } from "./script-intent-model.ts";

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
