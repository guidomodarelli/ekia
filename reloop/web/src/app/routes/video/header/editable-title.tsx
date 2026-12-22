/**
 * The video's title. The owner edits it in place: Enter saves, Esc cancels, it
 * is saved on leaving only if it changed and never empty; when Reloop refuses it, what was typed stays; a pasted text goes in plain, on one line.
 */
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { cn } from "cn";
import { useReview, useVideoMeta } from "../state/review-context.tsx";

/**
 * The pencil that shows on hover at the end of an editable title: its shape as a mask (the stroke's color in the SVG
 * does not matter), painted with `bg-muted-foreground`.
 */
const PENCIL_MASK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M17 3.5a2.1 2.1 0 0 1 3 3L8 18.5l-4 1 1-4z'/%3E%3C/svg%3E\")";

/**
 * The page's `<h1>`. Its text lives in the DOM (it is edited there): it is written from the meta when the meta
 * changes, unless the person is editing it.
 *
 * @returns the title.
 */
export function EditableTitle() {
  const review = useReview();
  const { meta } = useVideoMeta();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cancelledRef = useRef(false);
  const title = meta.title;

  useLayoutEffect(() => {
    const heading = headingRef.current;
    if (heading && document.activeElement !== heading) heading.textContent = title;
    document.title = `${title} · Reloop`;
  }, [title]);

  const save = async (heading: HTMLHeadingElement): Promise<void> => {
    const saved = review.meta().title;
    const typed = (heading.textContent ?? "").trim();
    heading.scrollTop = 0;
    if (cancelledRef.current || typed === saved || !typed) {
      cancelledRef.current = false;
      heading.textContent = saved;
      if (!typed && saved) review.toast("El título no puede quedar vacío");
      return;
    }
    heading.textContent = typed;
    const changed = await review.save(() => review.calls.changeMeta({ title: typed }), "No se pudo guardar el título.");
    if (changed) review.toast("Título guardado");
    // refused (too long, Reloop off): what was typed stays to correct it, and leaving the title sends it again
  };

  return (
    <h1
      ref={headingRef}
      contentEditable={review.isOwner ? true : undefined}
      suppressContentEditableWarning
      spellCheck={false}
      style={review.isOwner ? ({ "--pencil": PENCIL_MASK } as CSSProperties) : undefined}
      className={cn(
        // a long one wraps to two lines and ends in «…», whole while editing; the vertical room is a border (overflow
        // clips at the padding, so a padding would show the top of the third line)
        "relative -ml-2.5 max-w-[calc(100%+10px)] min-w-0 flex-[0_1_auto] overflow-hidden rounded-lg border-y-4 border-x-0 border-solid border-transparent px-2.5 display-title text-[28px] leading-[1.15] [overflow-wrap:anywhere] text-foreground lg:text-[34px]",
        "[display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [line-clamp:2]",
        review.isOwner &&
          "cursor-text pr-[38px] caret-primary outline-none transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
        // the pencil: out of the flow (the two-line clamp does not count it), grown on hover
        review.isOwner &&
          "after:pointer-events-none after:absolute after:top-1/2 after:right-2.5 after:size-[18px] after:-translate-y-1/2 after:scale-0 after:bg-muted-foreground after:[-webkit-mask:var(--pencil)_center/contain_no-repeat] after:[mask:var(--pencil)_center/contain_no-repeat] after:transition-transform after:duration-150 after:content-[''] motion-reduce:after:transition-none",
        review.isOwner &&
          "[@media(hover:hover)]:[&:hover:not(:focus)]:bg-muted [@media(hover:hover)]:[&:hover:not(:focus)]:after:scale-100",
        // editing: ReUI's focus ring, the whole title
        review.isOwner &&
          "focus:block focus:bg-background focus:ring-3 focus:ring-ring/50 focus:[-webkit-line-clamp:unset] focus:[line-clamp:none]",
      )}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelledRef.current = true;
          event.currentTarget.blur();
        }
      }}
      onPaste={(event) => {
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain").replace(/\s+/g, " ");
        document.execCommand("insertText", false, text);
      }}
      onBlur={(event) => {
        if (review.isOwner) void save(event.currentTarget);
      }}
    />
  );
}
