/**
 * The video's pauses on the phone (03/12/2026), from the pauses button: a panel from the right over everything (the shared
 * `Sheet`, like the comments) with the same list as the video page (`PauseReview`). Listening to a pause closes the panel
 * and plays the reel from a second before it.
 */
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { PauseReview } from "../../components/pause-review.tsx";

/**
 * The drawer.
 *
 * @param props the video, what to do to listen to a moment of the reel and when it closes.
 * @returns the drawer.
 */
export function PausesDrawer({
  vid,
  onListen,
  onClose,
}: {
  vid: string;
  onListen: (from: number, to: number) => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      side="right"
      title="Pausas"
      hideCloseButton
      className={cn(
        "w-[min(92vw,420px)] gap-0 p-0 pt-[env(safe-area-inset-top,0px)] data-[side=right]:sm:max-w-[420px]",
        "[&_[data-slot=sheet-header]]:border-b [&_[data-slot=sheet-header]]:p-4 [&_[data-slot=sheet-header]]:pr-20",
        "[&_[data-slot=sheet-title]]:font-serif [&_[data-slot=sheet-title]]:text-2xl",
      )}
    >
      <Button
        variant="ghost"
        className="absolute top-[calc(0.75rem+env(safe-area-inset-top,0px))] right-3"
        onClick={onClose}
      >
        Listo
      </Button>
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom,0px),22px)" }}
      >
        <PauseReview vid={vid} onListen={onListen} />
      </div>
    </Sheet>
  );
}
