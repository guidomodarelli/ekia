/**
 * A video's state with «Claude atento» in the library: a light and a short text (pedido, trabajando, listo, no pudo),
 * with no box. When Claude finished a new version, a link to it. In the list it goes next to the name, cut to fit (the
 * full text is in its tooltip).
 */
import { cn } from "cn";
import { VIDEO_ATTENTIVE_TEXTS, type VideoAttentiveDescription } from "../../../comun/attentive-status.ts";

/** The text's and the light's color for each state (amber and pulsing while asked or working). */
const STATE_COLORS: Record<VideoAttentiveDescription["state"], { text: string; light: string }> = {
  requested: { text: "text-warning-foreground", light: "bg-warning text-warning motion-safe:animate-light-pulse" },
  working: { text: "text-warning-foreground", light: "bg-warning text-warning motion-safe:animate-light-pulse" },
  done: { text: "text-success-foreground", light: "bg-success" },
  failed: { text: "text-destructive-foreground", light: "bg-destructive" },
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
  const colors = STATE_COLORS[description.state];
  const newVersion = compact ? null : description.nueva;
  return (
    <span
      data-state={description.state}
      title={description.detalle}
      className={cn(
        "flex min-w-0 items-center gap-x-2 gap-y-1 text-xs leading-[1.3] font-medium",
        colors.text,
        compact
          ? "ml-auto min-w-[7px] flex-[0_1_auto] flex-nowrap overflow-hidden whitespace-nowrap"
          : "mt-1.5 flex-wrap",
      )}
    >
      <i aria-hidden="true" className={cn("size-[7px] flex-none rounded-full", colors.light)} />
      <span className="overflow-hidden text-ellipsis">{description.chip}</span>
      {newVersion ? (
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-success-foreground underline underline-offset-3"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onOpenNewVersion(newVersion);
          }}
        >
          {VIDEO_ATTENTIVE_TEXTS.done.verVersion}
        </button>
      ) : null}
    </span>
  );
}
