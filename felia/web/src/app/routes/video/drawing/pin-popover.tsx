/**
 * The pinned comment's popover (like Frame.io, text only): it opens next to the pin, asks for the name if there is
 * none yet, Enter sends and Esc cancels. It floats over the video, so it has a surface (dark, like the controls).
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { FrameRect } from "../model/drawing.ts";
import { timecode } from "../model/time.ts";
import { usePlayback, useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";

/** The space between the pin and the popover, and the popover and the stage's edge. */
const PIN_GAP_PX = 22;
const EDGE_PX = 12;

/** The popover's two fields: no box of their own, a line under the name. */
const FIELD =
  "w-full resize-none rounded-none border-0 bg-transparent px-0 py-0.5 text-sm text-paper outline-none placeholder:text-paper/45";
/** Its two buttons. */
const ACTION = "cursor-pointer rounded-lg border-0 px-3 py-[7px] text-[13px] font-medium";

/**
 * The popover.
 *
 * @param props the video frame and the stage's size, to place it next to the pin and inside the video.
 * @returns the popover.
 */
export function PinPopover({
  frame,
  stageWidth,
  stageHeight,
}: {
  frame: FrameRect;
  stageWidth: number;
  stageHeight: number;
}) {
  const review = useReview();
  const { fps } = useVideoMeta();
  // a snapshot on purpose: whether to ask for the name is decided when the popover opens, not while typing it
  const [typedName] = useState(() => review.state().name.trim());
  const [name, setName] = useState("");
  const text = useReviewValue((state) => state.pinText);
  const tin = useReviewValue((state) => state.draft.tin);
  const currentTime = usePlayback((state) => state.currentTime);
  const [position, setPosition] = useState({ left: EDGE_PX, top: EDGE_PX });
  const boxRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const pin = review.state().draft.pin;
    const box = boxRef.current;
    if (!pin || !box) return;
    const pinX = frame.left + pin.x * frame.width;
    const pinY = frame.top + pin.y * frame.height;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    let left = pinX + PIN_GAP_PX;
    if (left + width > stageWidth - EDGE_PX) left = pinX - PIN_GAP_PX - width;
    setPosition({
      left: Math.max(EDGE_PX, Math.min(stageWidth - width - EDGE_PX, left)),
      top: Math.max(EDGE_PX, Math.min(stageHeight - height - EDGE_PX, pinY - height / 2)),
    });
    (typedName ? textRef.current : nameRef.current)?.focus();
    // where it opens is decided once, when it opens
  }, [review, typedName]);

  const send = async (): Promise<void> => {
    const author = (typedName || name).trim();
    const body = review.state().pinText.trim();
    if (!author) return review.toast("Poné tu nombre");
    if (!body) return review.toast("Escribí el comentario");
    if (!typedName) review.setName(author);
    review.rememberName(author);
    const draft = review.state().draft;
    const saved = await review.save(
      () =>
        review.calls.comment({
          name: author,
          text: body,
          t: draft.tin ?? review.playback.state().currentTime,
          out: draft.tout,
          pin: draft.pin,
          draw: [],
        }),
      "No se pudo guardar el comentario.",
    );
    if (!saved) return;
    review.updateDraft({ pin: null, tin: null, tout: null });
    review.setPinText("");
    review.closePin(true);
    review.toast("Comentario anclado guardado");
  };

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label="Comentario anclado"
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
      className="absolute z-(--layer-page-floating) box-border w-[min(340px,calc(100%-24px))] rounded-[14px] border border-paper/12 bg-player-surface p-3 text-paper shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="mb-2 flex items-center gap-2">
        <span className="rounded-md bg-[#f5c542]/14 px-2 py-[3px] text-xs font-semibold text-[#f5c542]">
          {timecode(tin ?? currentTime, fps)}
        </span>
        <span title="Comentario anclado" aria-hidden="true">
          📍
        </span>
      </div>
      {typedName ? null : (
        <input
          ref={nameRef}
          className={`${FIELD} mb-1.5 border-b border-solid border-paper/15 pb-1.5`}
          placeholder="Tu nombre"
          aria-label="Tu nombre"
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              textRef.current?.focus();
            } else if (event.key === "Escape") review.closePin(false);
          }}
        />
      )}
      <textarea
        ref={textRef}
        className={FIELD}
        rows={3}
        placeholder="Dejá tu comentario sobre este punto…"
        aria-label="Comentario sobre este punto"
        data-pin-text
        value={text}
        onChange={(event) => review.setPinText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void send();
          } else if (event.key === "Escape") {
            event.preventDefault();
            review.closePin(false);
          }
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <span className="mr-auto text-[11px] whitespace-nowrap text-paper/40">Enter envía</span>
        <button type="button" className={`${ACTION} bg-paper/10 text-paper`} onClick={() => review.closePin(false)}>
          Cancelar
        </button>
        <button type="button" className={`${ACTION} bg-paper text-ink`} onClick={() => void send()}>
          Comentar
        </button>
      </div>
    </div>
  );
}
