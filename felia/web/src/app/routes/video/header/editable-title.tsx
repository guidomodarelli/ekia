/**
 * The video's title, in Shrikhand like every Felia title. The owner edits it in place: Enter saves, Esc cancels, it
 * is saved on leaving only if it changed and never empty; a pasted text goes in plain, on one line.
 */
import { createEffect } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useReview } from "../state/review-context.ts";
import styles from "../video-page.module.css";

/**
 * The page's `<h1>`. Its text lives in the DOM (it is edited there): it is written from the meta when the meta
 * changes, unless the person is editing it.
 *
 * @returns the title.
 */
export function EditableTitle(): JSX.Element {
  const review = useReview();
  let heading: HTMLHeadingElement | undefined;
  let cancelled = false;

  createEffect(
    () => review.meta().title,
    (title) => {
      if (heading && document.activeElement !== heading) heading.textContent = title;
      document.title = `${title} · Felia`;
    },
  );

  const save = async (): Promise<void> => {
    if (!heading) return;
    const saved = review.meta().title;
    const title = (heading.textContent ?? "").trim();
    heading.scrollTop = 0;
    if (cancelled || title === saved || !title) {
      cancelled = false;
      heading.textContent = saved;
      if (!title && saved) review.toast("El título no puede quedar vacío");
      return;
    }
    heading.textContent = title;
    const meta = await review.save(() => review.calls.changeMeta({ title }), "No se pudo guardar el título.");
    if (meta) review.toast("Título guardado");
    else heading.textContent = saved;
  };

  return (
    <h1
      ref={(element) => (heading = element)}
      class={[styles.title, { [styles.titleEditable ?? ""]: review.isOwner }]}
      contenteditable={review.isOwner ? "true" : undefined}
      spellcheck="false"
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          heading?.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelled = true;
          heading?.blur();
        }
      }}
      onPaste={(event) => {
        event.preventDefault();
        const text = (event.clipboardData?.getData("text/plain") ?? "").replace(/\s+/g, " ");
        document.execCommand("insertText", false, text);
      }}
      onBlur={() => {
        if (review.isOwner) void save();
      }}
    />
  );
}
