/**
 * The video's comments, from the ☰ button: a panel from the right over everything, in time order. Picking one jumps
 * the video to it, shows its drawing and closes the panel.
 */
import { For, Show, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { timecode } from "./lite-format.ts";
import type { VideoComment } from "./lite-queries.ts";
import styles from "./lite.module.css";

/**
 * The drawer.
 *
 * @param props the comments, the picked one, the video's fps and what to do when one is picked or it closes.
 * @returns the drawer.
 */
export function CommentsDrawer(props: {
  comments: VideoComment[];
  selectedId: string | null;
  fps: number;
  onPick: (comment: VideoComment) => void;
  onClose: () => void;
}): JSX.Element {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
  const sorted = () => [...props.comments].sort((first, second) => first.t - second.t);
  let list!: HTMLDivElement;
  onSettled(() => {
    list.querySelector(`.${styles.commentSelected}`)?.scrollIntoView?.({ block: "center" });
  });
  return (
    <div class={styles.drawer} role="dialog" aria-modal="true" aria-label="Comentarios">
      <div class={styles.backdrop} onClick={() => props.onClose()} />
      <aside class={styles.drawerPanel}>
        <header>
          <h2 class="font-serif">Comentarios</h2>
          <button type="button" onClick={() => props.onClose()}>
            Listo
          </button>
        </header>
        <div class={styles.drawerList} ref={(element) => (list = element)}>
          <Show when={sorted().length} fallback={<p class={styles.empty}>Todavía no hay comentarios en este video.</p>}>
            <For each={sorted()}>
              {(comment) => (
                <button
                  type="button"
                  class={[styles.comment, props.selectedId === comment.id && styles.commentSelected]}
                  onClick={() => props.onPick(comment)}
                >
                  <span class={styles.commentHead}>
                    <i class={styles.dot} style={{ background: comment.color || "#121215" }} />
                    <b>{comment.name}</b>
                    <span>
                      {timecode(comment.t, props.fps)}
                      {comment.out != null ? ` → ${timecode(comment.out, props.fps)}` : ""}
                    </span>
                    <Show when={comment.verdict}>
                      <span class={[styles.badge, comment.verdict === "good" ? styles.badgeGood : styles.badgeBad]}>
                        {comment.verdict === "good" ? "✓ Bien" : "✗ Mal"}
                      </span>
                    </Show>
                    {(comment.draw ?? []).length || comment.pin ? " ✏️" : ""}
                    <Show when={comment.resolved}>
                      <span class={[styles.badge, styles.badgeDone]}>Resuelto</span>
                    </Show>
                  </span>
                  <Show when={comment.text}>
                    <p>{comment.text}</p>
                  </Show>
                  <Show when={(comment.replies ?? []).length}>
                    <span class={styles.commentHead}>
                      {(comment.replies ?? []).length} respuesta{(comment.replies ?? []).length > 1 ? "s" : ""}
                    </span>
                  </Show>
                </button>
              )}
            </For>
          </Show>
        </div>
      </aside>
    </div>
  );
}
