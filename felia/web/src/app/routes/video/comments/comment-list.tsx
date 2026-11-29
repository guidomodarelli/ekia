/**
 * The comments, as rows of a list (no cards): who, good or bad, when (a moment or a range, which repeats in a loop),
 * the text, whether it has a pin or drawings, its replies, and resolve, edit, reply and delete. Claude's comments carry
 * an orange mark. While the video plays, the row of what is on screen lights up and comes into view.
 */
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { cn } from "cn";
import { Button } from "../../../../ui/button.tsx";
import { useConfirm } from "../../../../ui/confirm-dialog.tsx";
import { Checkbox, Label, TextInput } from "../../../../ui/fields.tsx";
import { isCommentActive } from "../drawing/drawing-layer.tsx";
import { initials, timecode } from "../model/time.ts";
import { INK_COLOR, type VideoComment } from "../model/video-meta.ts";
import { usePlayback, useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";
import { editComment } from "./draft-actions.ts";

const isClaude = (name: string): boolean => /^claude$/i.test(name.trim());

/** Good and bad, with their colors. */
const VERDICT_TAGS = {
  good: { text: "✓ BIEN", className: "bg-status-approved-soft text-status-approved-foreground" },
  bad: { text: "✗ MAL", className: "bg-status-rejected-soft text-status-rejected-foreground" },
} as const;

/** The small actions of a row: words, no box. */
const ROW_ACTION = "cursor-pointer border-0 bg-transparent px-0 py-1 text-xs text-ink-soft hover:text-ink";

/**
 * One comment.
 *
 * @param props the comment and whether it is lit (selected, or on screen while it plays).
 * @returns the row.
 */
function CommentRow({ comment, lit }: { comment: VideoComment; lit: boolean }) {
  const review = useReview();
  const confirm = useConfirm();
  const { meta, fps, canComment } = useVideoMeta();
  const resolvedId = useId();
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState("");
  const replyRef = useRef<HTMLInputElement>(null);
  const color = comment.color || INK_COLOR;
  const when = timecode(comment.t, fps) + (comment.out != null ? ` → ${timecode(comment.out, fps)}` : "");
  const drawings = comment.draw?.length ?? 0;
  const marks = [comment.pin ? "📍 anclado" : "", drawings ? `✎ ${drawings} dibujo${drawings > 1 ? "s" : ""}` : ""]
    .filter(Boolean)
    .join(" · ");
  const claude = isClaude(comment.name);

  useEffect(() => {
    if (replying) replyRef.current?.focus();
  }, [replying]);

  const resolve = (resolved: boolean): void => {
    void review.save(
      () => review.calls.resolve(comment.id, resolved, review.state().name),
      "No se pudo marcar el comentario.",
    );
  };

  const sendReply = async (): Promise<void> => {
    const name = review.state().name.trim();
    const text = reply.trim();
    if (!name || !text) return review.toast("Poné tu nombre y la respuesta");
    review.rememberName(name);
    const saved = await review.save(
      () => review.calls.reply(comment.id, name, text),
      "No se pudo guardar la respuesta.",
    );
    if (saved) {
      setReply("");
      setReplying(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!(await confirm({ title: "¿Borrar este comentario?", confirmLabel: "Borrar" }))) return;
    await review.save(() => review.calls.deleteComment(comment.id), "No se pudo borrar el comentario.");
  };

  const faded = comment.resolved && "opacity-55";

  return (
    <li
      data-comment-id={comment.id}
      style={{ "--comment-color": claude ? "#f5a54a" : color } as CSSProperties}
      className={cn(
        "relative border-b border-line-soft py-3.5 pr-3 pl-4 text-sm leading-normal transition-colors duration-150",
        // the comment on screen (or chosen): a line in its author's color on the left and a faint tint
        "before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-[3px] before:rounded-[3px] before:content-['']",
        (lit || claude) && "before:bg-(--comment-color)",
        lit && "bg-[color-mix(in_srgb,var(--comment-color)_7%,transparent)]",
      )}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target === event.currentTarget || target.dataset.commentText !== undefined) review.goToComment(comment);
      }}
    >
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1.5", faded)}>
        <span
          className="flex size-6 flex-none items-center justify-center rounded-full text-[10px] font-semibold text-white"
          style={{ background: color }}
          aria-hidden="true"
        >
          {initials(comment.name)}
        </span>
        <b className={cn("min-w-0 font-semibold [overflow-wrap:anywhere]", claude && "text-[#b4541a]")}>
          {comment.name}
        </b>
        {comment.verdict ? (
          <span
            className={cn(
              "inline-block rounded-[5px] px-1.5 py-px text-[10px] font-semibold tracking-[0.04em]",
              VERDICT_TAGS[comment.verdict].className,
            )}
          >
            {VERDICT_TAGS[comment.verdict].text}
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-1.5">
          {comment.out != null ? (
            <button
              type="button"
              title="Repetir este rango en loop"
              className="cursor-pointer rounded border border-line bg-transparent px-1.5 py-0.5 text-[11px] whitespace-nowrap text-ink-soft hover:border-brand hover:text-brand"
              onClick={(event) => {
                event.stopPropagation();
                review.startLoop(comment.t, comment.out ?? comment.t);
              }}
            >
              ↻ Repetir
            </button>
          ) : null}
          <button
            type="button"
            aria-label={`Ir a ${when}`}
            className="cursor-pointer rounded border-0 px-1.5 py-0.5 text-[11px] whitespace-nowrap tabular-nums"
            style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)` }}
            onClick={() => review.goToComment(comment)}
          >
            {when}
          </button>
        </span>
      </div>
      <p data-comment-text className={cn("mt-2 mb-0 whitespace-pre-wrap [overflow-wrap:anywhere]", faded)}>
        {comment.text}
        {comment.edited ? " (editado)" : ""}
      </p>
      {marks ? (
        <p className={cn("mt-1 mb-0 text-[10px] tracking-[0.05em] text-ink-mute uppercase", faded)}>{marks}</p>
      ) : null}
      {comment.replies?.length ? (
        <ul
          aria-label={`Respuestas a ${comment.name}`}
          className={cn("mt-2 mb-0 flex list-none flex-col gap-1.5 border-l border-line py-0 pr-0 pl-3", faded)}
        >
          {comment.replies.map((item, index) => (
            // a reply has no id: its place under the comment is what it is (new ones go at the end)
            // oxlint-disable-next-line react/no-array-index-key
            <li key={index} className="text-[12.5px] leading-normal [overflow-wrap:anywhere]">
              <b style={{ color: meta.colors?.[item.name.trim().toLowerCase()] ?? INK_COLOR }}>{item.name}</b>{" "}
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-ink-soft">
        <span className="mr-auto flex items-center gap-1.5">
          <Checkbox id={resolvedId} checked={!!comment.resolved} onCheckedChange={resolve} />
          <Label htmlFor={resolvedId} className="cursor-pointer text-xs font-normal text-ink-soft">
            Resuelto
          </Label>
        </span>
        {canComment ? (
          <>
            <button type="button" className={ROW_ACTION} onClick={() => editComment(review, comment)}>
              Editar
            </button>
            <button
              type="button"
              className={ROW_ACTION}
              aria-expanded={replying}
              onClick={() => setReplying(!replying)}
            >
              Responder
            </button>
          </>
        ) : null}
        {review.isOwner ? (
          <button
            type="button"
            className={cn(ROW_ACTION, "text-ink-mute hover:text-record")}
            onClick={() => void remove()}
          >
            Borrar
          </button>
        ) : null}
      </div>
      {replying ? (
        <form
          className="mt-2 flex gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void sendReply();
          }}
        >
          <TextInput
            ref={replyRef}
            className="h-8 min-w-0 flex-1 text-[13px]"
            placeholder="Tu respuesta…"
            aria-label={`Tu respuesta a ${comment.name}`}
            value={reply}
            onChange={(event) => setReply(event.currentTarget.value)}
          />
          <Button type="submit" variant="ink" size="compact">
            Enviar
          </Button>
        </form>
      ) : null}
    </li>
  );
}

/**
 * The list.
 *
 * @returns the list, or what to do when it is empty.
 */
export function CommentList() {
  const review = useReview();
  const { meta } = useVideoMeta();
  const hiddenPeople = useReviewValue((state) => state.hiddenPeople);
  const selected = useReviewValue((state) => state.selected);
  const seconds = usePlayback((state) => state.currentTime);
  const paused = usePlayback((state) => state.paused);
  const listRef = useRef<HTMLUListElement>(null);
  const hoveringRef = useRef(false);
  const lastScrolledRef = useRef<string | null>(null);

  const visible = (meta.comments ?? []).filter((comment) => !hiddenPeople.has(comment.name));
  // toSorted is ES2023 and tsconfig targets ES2022: this is the filter's own copy
  // oxlint-disable-next-line unicorn/no-array-sort
  const comments = visible.sort((first, second) => first.t - second.t);
  const isLit = (comment: VideoComment): boolean =>
    selected === comment.id || (!paused && isCommentActive(comment, seconds, false));
  const firstLit = comments.find(isLit)?.id ?? null;

  // while it plays, the first lit row comes into view (unless the mouse is over the list)
  useEffect(() => {
    const list = listRef.current;
    if (!list || hoveringRef.current || review.playback.state().paused) return;
    if (!firstLit || firstLit === lastScrolledRef.current) return;
    lastScrolledRef.current = firstLit;
    const row = list.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(firstLit)}"]`);
    const box = list.parentElement;
    if (!row || !box) return;
    const rowRect = row.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (rowRect.top < boxRect.top || rowRect.bottom > boxRect.bottom)
      box.scrollTo?.({ top: box.scrollTop + rowRect.top - boxRect.top - 12, behavior: "smooth" });
  }, [firstLit, review]);

  if (!comments.length)
    return (
      <p className="m-0 px-1 py-6 text-sm leading-normal text-ink-mute">
        Todavía no hay comentarios. Pausá, dibujá sobre el video y escribí.
      </p>
    );

  return (
    <ul
      ref={listRef}
      aria-label="Comentarios"
      className="m-0 list-none p-0"
      onMouseEnter={() => {
        hoveringRef.current = true;
      }}
      onMouseLeave={() => {
        hoveringRef.current = false;
      }}
    >
      {comments.map((comment) => (
        <CommentRow key={comment.id} comment={comment} lit={isLit(comment)} />
      ))}
    </ul>
  );
}
