/**
 * The video's comments, from the ☰ button: a panel from the right over everything (the shared `Sheet`), in time order.
 * Picking one jumps the video to it, shows its drawing and closes the panel.
 */
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { timecode } from "./lite-format.ts";
import type { VideoComment } from "./lite-queries.ts";

/** A small tag in a comment's line (its verdict, «Resuelto»). */
const TAG = "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold";

/**
 * The drawer.
 *
 * @param props the comments, the picked one, the video's fps and what to do when one is picked or it closes.
 * @returns the drawer.
 */
export function CommentsDrawer({
  comments,
  selectedId,
  fps,
  onPick,
  onClose,
}: {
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
        "w-[min(88vw,400px)] gap-0 rounded-l-[20px] bg-paper p-0 pt-[env(safe-area-inset-top,0px)] data-[side=right]:sm:max-w-[400px]",
        "[&_[data-slot=sheet-header]]:border-b [&_[data-slot=sheet-header]]:border-line [&_[data-slot=sheet-header]]:py-2.5",
        "[&_[data-slot=sheet-header]]:pr-20 [&_[data-slot=sheet-header]]:pl-[18px]",
        "[&_[data-slot=sheet-title]]:font-serif [&_[data-slot=sheet-title]]:text-[30px] [&_[data-slot=sheet-title]]:font-normal",
      )}
    >
      <Button
        variant="ghost"
        className="absolute top-[calc(14px+env(safe-area-inset-top,0px))] right-2 h-10 px-3 text-base font-semibold text-brand"
        onClick={onClose}
      >
        Listo
      </Button>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom,0px),22px)" }}
      >
        {sorted.length ? (
          sorted.map((comment) => {
            const replies = (comment.replies ?? []).length;
            const isSelected = selectedId === comment.id;
            return (
              <Button
                key={comment.id}
                variant="ghost"
                data-selected={isSelected ? "" : undefined}
                className={cn(
                  "block h-auto w-full rounded-none border-0 border-b border-line px-[18px] py-3 text-left font-normal whitespace-normal hover:bg-ink/4",
                  isSelected && "bg-brand-soft shadow-[inset_3px_0_0_var(--brand)] hover:bg-brand-soft",
                )}
                onClick={() => onPick(comment)}
              >
                <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-mute">
                  <i
                    className="inline-block size-2 flex-none rounded-full"
                    style={{ background: comment.color || "var(--ink)" }}
                    aria-hidden="true"
                  />
                  <b className="font-semibold text-ink">{comment.name}</b>
                  <span>
                    {timecode(comment.t, fps)}
                    {comment.out != null ? ` → ${timecode(comment.out, fps)}` : ""}
                  </span>
                  {comment.verdict ? (
                    <span
                      className={cn(
                        TAG,
                        comment.verdict === "good"
                          ? "bg-status-approved-soft text-status-approved-foreground"
                          : "bg-status-rejected-soft text-status-rejected-foreground",
                      )}
                    >
                      {comment.verdict === "good" ? "✓ Bien" : "✗ Mal"}
                    </span>
                  ) : null}
                  {(comment.draw ?? []).length || comment.pin ? " ✏️" : ""}
                  {comment.resolved ? <span className={cn(TAG, "bg-line-soft text-ink-soft")}>Resuelto</span> : null}
                </span>
                {comment.text ? (
                  <span className="mt-1 block text-[15px] leading-[1.4] [overflow-wrap:anywhere] whitespace-pre-wrap text-ink select-text">
                    {comment.text}
                  </span>
                ) : null}
                {replies ? (
                  <span className="mt-1 flex text-[12.5px] text-ink-mute">
                    {replies} respuesta{replies > 1 ? "s" : ""}
                  </span>
                ) : null}
              </Button>
            );
          })
        ) : (
          <p className="px-4 py-7 text-center text-sm text-ink-mute">Todavía no hay comentarios en este video.</p>
        )}
      </div>
    </Sheet>
  );
}
