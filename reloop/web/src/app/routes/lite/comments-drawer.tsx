/**
 * The video's comments, from the ☰ button: a panel from the right over everything (the shared `Sheet`), in time order.
 * Picking one jumps the video to it, shows its drawing and closes the panel. Each comment is a row (a ghost `Button`);
 * its verdict and «Resuelto» are the shared `StatusBadge`.
 */
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { CommentAction } from "../production/comment-action.tsx";
import { timecode } from "./lite-format.ts";
import type { VideoComment } from "./lite-queries.ts";

/**
 * The drawer.
 *
 * @param props the comments, the picked one, the video's fps and what to do when one is picked or it closes.
 * @returns the drawer.
 */
export function CommentsDrawer({
  vid,
  title,
  comments,
  selectedId,
  fps,
  onPick,
  onClose,
}: {
  vid: string;
  title: string;
  comments: VideoComment[];
  selectedId: string | null;
  fps: number;
  onPick: (comment: VideoComment) => void;
  onClose: () => void;
}) {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
  const sorted = [...comments].sort((first, second) => first.t - second.t);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      side="right"
      title="Comentarios"
      titleClassName="display-title text-2xl"
      hideCloseButton
      onOpenAutoFocus={(event) => {
        // the picked comment in view (and the focus on it), not on «Listo»
        const picked = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("[data-selected]");
        if (!picked) return;
        event.preventDefault();
        picked.scrollIntoView?.({ block: "center" });
        picked.focus();
      }}
      className={cn(
        "w-[min(88vw,400px)] gap-0 p-0 pt-[env(safe-area-inset-top,0px)] data-[side=right]:sm:max-w-[400px]",
        "[&_[data-slot=sheet-header]]:border-b [&_[data-slot=sheet-header]]:p-4 [&_[data-slot=sheet-header]]:pr-20",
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
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-2"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom,0px),22px)" }}
      >
        {sorted.length ? (
          sorted.map((comment) => {
            const replies = (comment.replies ?? []).length;
            const isSelected = selectedId === comment.id;
            return (
              <div key={comment.id} className="border-b pb-1">
                <Button
                  variant="ghost"
                  data-selected={isSelected ? "" : undefined}
                  className={cn(
                    // a row with several lines: ReUI's ghost button, tall enough for its text
                    "h-auto w-full flex-col items-stretch gap-1 py-2.5 text-left font-normal whitespace-normal",
                    isSelected && "bg-muted",
                  )}
                  onClick={() => onPick(comment)}
                >
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <i
                      className="inline-block size-2 flex-none rounded-full"
                      // the comment's own color (data saved with it); without one, the text's color
                      style={{ background: comment.color || "var(--foreground)" }}
                      aria-hidden="true"
                    />
                    <b className="font-semibold text-foreground">{comment.name}</b>
                    <span>
                      {timecode(comment.t, fps)}
                      {comment.out != null ? ` → ${timecode(comment.out, fps)}` : ""}
                    </span>
                    {comment.verdict ? (
                      <StatusBadge tone={comment.verdict === "good" ? "approved" : "rejected"}>
                        {comment.verdict === "good" ? "✓ Bien" : "✗ Mal"}
                      </StatusBadge>
                    ) : null}
                    {(comment.draw ?? []).length || comment.pin ? " ✏️" : ""}
                    {comment.resolved ? <StatusBadge tone="none">Resuelto</StatusBadge> : null}
                  </span>
                  {comment.text ? (
                    <span className="block text-[15px] leading-[1.4] [overflow-wrap:anywhere] whitespace-pre-wrap text-foreground select-text">
                      {comment.text}
                    </span>
                  ) : null}
                  {replies ? (
                    <span className="text-xs text-muted-foreground">
                      {replies} respuesta{replies > 1 ? "s" : ""}
                    </span>
                  ) : null}
                </Button>
                <CommentAction video={vid} title={title} comment={comment} lite />
              </div>
            );
          })
        ) : (
          <EmptyState title="Todavía no hay comentarios en este video." />
        )}
      </div>
    </Sheet>
  );
}
