/**
 * The comments, as rows of a list (no cards): who, good or bad, when (a moment or a range, which repeats in a loop),
 * the text, whether it has a pin or drawings, its replies, and resolve, edit, reply and delete. Claude's comments carry
 * an orange mark. While the video plays, the row of what is on screen lights up and comes into view.
 */
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { isCommentActive } from "../drawing/drawing-layer.tsx";
import { initials, timecode } from "../model/time.ts";
import { INK_COLOR, type VideoComment } from "../model/video-meta.ts";
import { useReview } from "../state/review-context.ts";
import { editComment } from "./draft-actions.ts";
import styles from "./comments.module.css";
import { ariaFlag } from "../model/aria.ts";

const isClaude = (name: string): boolean => /^claude$/i.test(name.trim());

/**
 * One comment.
 *
 * @param props the comment and whether it is lit (selected, or on screen while it plays).
 * @returns the row.
 */
function CommentRow(props: { comment: VideoComment; lit: boolean }): JSX.Element {
  const review = useReview();
  const [replying, setReplying] = createSignal(false);
  const [reply, setReply] = createSignal("");
  let replyField: HTMLInputElement | undefined;
  const color = (): string => props.comment.color || INK_COLOR;
  const when = (): string =>
    timecode(props.comment.t, review.fps()) +
    (props.comment.out != null ? ` → ${timecode(props.comment.out, review.fps())}` : "");
  const marks = (): string => {
    const drawings = props.comment.draw?.length ?? 0;
    return [props.comment.pin ? "📍 anclado" : "", drawings ? `✎ ${drawings} dibujo${drawings > 1 ? "s" : ""}` : ""]
      .filter(Boolean)
      .join(" · ");
  };

  const resolve = (resolved: boolean): void => {
    void review.save(
      () => review.calls.resolve(props.comment.id, resolved, review.name()),
      "No se pudo marcar el comentario.",
    );
  };

  const sendReply = async (): Promise<void> => {
    const name = review.name().trim();
    const text = reply().trim();
    if (!name || !text) return review.toast("Poné tu nombre y la respuesta");
    review.rememberName(name);
    const meta = await review.save(
      () => review.calls.reply(props.comment.id, name, text),
      "No se pudo guardar la respuesta.",
    );
    if (meta) {
      setReply("");
      setReplying(false);
    }
  };

  const remove = (): void => {
    if (!confirm("¿Borrar este comentario?")) return;
    void review.save(() => review.calls.deleteComment(props.comment.id), "No se pudo borrar el comentario.");
  };

  return (
    <li
      class={[
        styles.row,
        {
          [styles.rowLit ?? ""]: props.lit,
          [styles.rowResolved ?? ""]: !!props.comment.resolved,
          [styles.rowClaude ?? ""]: isClaude(props.comment.name),
        },
      ]}
      style={{ "--c": color() }}
      data-comment-id={props.comment.id}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target === event.currentTarget || target.dataset.commentText !== undefined)
          review.goToComment(props.comment);
      }}
    >
      <div class={styles.rowHead}>
        <span class={styles.avatar} style={{ background: color() }} aria-hidden="true">
          {initials(props.comment.name)}
        </span>
        <b class={styles.author}>{props.comment.name}</b>
        <Show when={props.comment.verdict}>
          {(verdict) => (
            <span class={[styles.verdictTag, styles[`verdict_${verdict()}`]]}>
              {verdict() === "good" ? "✓ BIEN" : "✗ MAL"}
            </span>
          )}
        </Show>
        <span class={styles.rowHeadEnd}>
          <Show when={props.comment.out != null}>
            <button
              type="button"
              class={styles.loopButton}
              title="Repetir este rango en loop"
              onClick={(event) => {
                event.stopPropagation();
                review.startLoop(props.comment.t, props.comment.out ?? props.comment.t);
              }}
            >
              ↻ Repetir
            </button>
          </Show>
          <button
            type="button"
            class={styles.when}
            style={{ color: color(), background: `color-mix(in srgb, ${color()} 13%, transparent)` }}
            aria-label={`Ir a ${when()}`}
            onClick={() => review.goToComment(props.comment)}
          >
            {when()}
          </button>
        </span>
      </div>
      <p class={styles.text} data-comment-text>
        {props.comment.text}
        {props.comment.edited ? " (editado)" : ""}
      </p>
      <Show when={marks()}>
        <p class={styles.marks}>{marks()}</p>
      </Show>
      <Show when={props.comment.replies?.length}>
        <ul class={styles.replies} aria-label={`Respuestas a ${props.comment.name}`}>
          <For each={props.comment.replies}>
            {(item) => (
              <li class={styles.reply}>
                <b style={{ color: review.meta().colors?.[item.name.trim().toLowerCase()] ?? INK_COLOR }}>
                  {item.name}
                </b>{" "}
                <span>{item.text}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class={styles.actions}>
        <label class={styles.resolved}>
          <input
            type="checkbox"
            checked={!!props.comment.resolved}
            onChange={(event) => resolve(event.currentTarget.checked)}
          />
          Resuelto
        </label>
        <Show when={review.canComment()}>
          <button type="button" class={styles.action} onClick={() => editComment(review, props.comment)}>
            Editar
          </button>
          <button
            type="button"
            class={styles.action}
            aria-expanded={ariaFlag(replying())}
            onClick={() => {
              setReplying(!replying());
              requestAnimationFrame(() => replyField?.focus());
            }}
          >
            Responder
          </button>
        </Show>
        <Show when={review.isOwner}>
          <button type="button" class={`${styles.action} ${styles.actionDanger}`} onClick={remove}>
            Borrar
          </button>
        </Show>
      </div>
      <Show when={replying()}>
        <form
          class={styles.replyForm}
          onSubmit={(event) => {
            event.preventDefault();
            void sendReply();
          }}
        >
          <input
            ref={(element) => (replyField = element)}
            class={styles.replyField}
            placeholder="Tu respuesta…"
            aria-label={`Tu respuesta a ${props.comment.name}`}
            value={reply()}
            onInput={(event) => setReply(event.currentTarget.value)}
          />
          <button type="submit" class={`btn-ink ${styles.replySend}`}>
            Enviar
          </button>
        </form>
      </Show>
    </li>
  );
}

/**
 * The list.
 *
 * @returns the list, or what to do when it is empty.
 */
export function CommentList(): JSX.Element {
  const review = useReview();
  let list: HTMLUListElement | undefined;
  let hovering = false;
  let lastScrolled: string | null = null;

  const comments = createMemo(() => {
    const visible = (review.meta().comments ?? []).filter((comment) => review.isVisible(comment));
    // toSorted is ES2023 and tsconfig targets ES2022: this is the filter's own copy
    // oxlint-disable-next-line unicorn/no-array-sort
    return visible.sort((first, second) => first.t - second.t);
  });
  const litIds = createMemo(() => {
    const seconds = review.playback.currentTime();
    const playing = !review.playback.paused();
    const selected = review.selected();
    const lit = new Set<string>();
    for (const comment of comments())
      if (selected === comment.id || (playing && isCommentActive(comment, seconds, false))) lit.add(comment.id);
    return lit;
  });

  // while it plays, the first lit row comes into view (unless the mouse is over the list)
  const followPlayback = (): void => {
    if (!list || hovering || review.playback.paused()) return;
    const first = comments().find((comment) => litIds().has(comment.id));
    if (!first || first.id === lastScrolled) return;
    lastScrolled = first.id;
    const row = list.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(first.id)}"]`);
    const box = list.parentElement;
    if (!row || !box) return;
    const rowRect = row.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (rowRect.top < boxRect.top || rowRect.bottom > boxRect.bottom)
      box.scrollTo?.({ top: box.scrollTop + rowRect.top - boxRect.top - 12, behavior: "smooth" });
  };

  createEffect(
    () => litIds(),
    () => followPlayback(),
  );

  return (
    <Show
      when={comments().length}
      fallback={<p class={styles.empty}>Todavía no hay comentarios. Pausá, dibujá sobre el video y escribí.</p>}
    >
      <ul
        ref={(element) => (list = element)}
        class={styles.list}
        aria-label="Comentarios"
        onMouseEnter={() => (hovering = true)}
        onMouseLeave={() => (hovering = false)}
      >
        <For each={comments()}>{(comment) => <CommentRow comment={comment} lit={litIds().has(comment.id)} />}</For>
      </ul>
    </Show>
  );
}
