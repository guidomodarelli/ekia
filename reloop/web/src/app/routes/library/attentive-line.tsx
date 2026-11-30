/**
 * A video's state with «Claude atento» in the library: a light and a short text (pedido, trabajando, listo, no pudo),
 * with no box. When Claude finished a new version, a link to it. In the list it goes next to the name, cut to fit (the
 * full text is in its tooltip).
 */
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { StatusDot, type StatusTone } from "../../../ui/status.tsx";
import { VIDEO_ATTENTIVE_TEXTS, type VideoAttentiveDescription } from "../../../comun/attentive-status.ts";

/** Each state's text color and light: «Claude trabajando» (`warning`, pulsing while asked or working), done, failed. */
const STATE_LOOK: Record<VideoAttentiveDescription["state"], { text: string; tone: StatusTone; pulse: boolean }> = {
  requested: { text: "text-warning-foreground", tone: "working", pulse: true },
  working: { text: "text-warning-foreground", tone: "working", pulse: true },
  done: { text: "text-success-foreground", tone: "approved", pulse: false },
  failed: { text: "text-destructive-foreground", tone: "rejected", pulse: false },
};

/**
 * The line, or nothing when nothing was asked for the video.
 *
 * @param props the description, whether it goes in a list row, and what opening the new version does.
 * @returns the line.
 */
export function AttentiveLine({
  description,
  compact = false,
  onOpenNewVersion,
}: {
  description: VideoAttentiveDescription | null;
  compact?: boolean;
  onOpenNewVersion: (address: string) => void;
}) {
  if (!description) return null;
  const look = STATE_LOOK[description.state];
  const newVersion = compact ? null : description.nueva;
  return (
    <span
      data-state={description.state}
      title={description.detalle}
      className={cn(
        "flex min-w-0 items-center gap-x-2 gap-y-1 text-xs leading-[1.3] font-medium",
        look.text,
        compact
          ? "ml-auto min-w-[7px] flex-[0_1_auto] flex-nowrap overflow-hidden whitespace-nowrap"
          : "mt-1.5 flex-wrap",
      )}
    >
      {/* the pulse is a ring of the text color (`animate-light-pulse` reads `currentColor`) */}
      <StatusDot tone={look.tone} className={cn(look.pulse && "text-warning motion-safe:animate-light-pulse")} />
      <span className="overflow-hidden text-ellipsis">{description.chip}</span>
      {newVersion ? (
        <Button
          variant="link"
          size="xs"
          className="h-auto p-0"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onOpenNewVersion(newVersion);
          }}
        >
          {VIDEO_ATTENTIVE_TEXTS.done.verVersion}
        </Button>
      ) : null}
    </span>
  );
}
