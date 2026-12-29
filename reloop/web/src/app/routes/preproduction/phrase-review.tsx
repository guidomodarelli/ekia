/**
 * What the owner says about each phrase in Guiones: a vote, or a comment, which they write in the chat like any other
 * about the document. Votes never include the script text.
 * @module phrase-review
 */
import { useRef, useState } from "react";
import { MessageSquare, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "cn";
import type { PhraseFeedback, PhraseReviewEdit } from "../../../comun/script-review.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { askToComment } from "../../document-chat/selection-place.ts";
import { plainTextOf } from "./script-text.ts";

export interface ReviewTools {
  values: Record<string, PhraseFeedback> | undefined;
  /** How many open comments each phrase has. */
  comments: ReadonlyMap<string, number>;
  disabled: boolean;
  /** Resolves once the editor has reconciled the version and its feedback. */
  save: (change: PhraseReviewEdit) => Promise<boolean>;
}

interface ReviewProps {
  tools: ReviewTools | undefined;
  id: string;
  name: string;
  text: string;
  /** The last confirmed wording: a vote is about those words. */
  savedText?: string;
}

/** Only mounts the interactive controls while this nonempty phrase is in review. */
export function PhraseReview({ tools, id, name, text, savedText = text }: ReviewProps) {
  if (!tools || !text.trim()) return null;
  const wording = plainTextOf(text);
  const feedback = wording === plainTextOf(savedText) ? tools.values?.[id] : undefined;
  return <ReviewRow key={`${id} ${wording}`} tools={tools} id={id} name={name} saved={feedback?.vote} />;
}

function ReviewRow({
  tools,
  id,
  name,
  saved,
}: {
  tools: ReviewTools;
  id: string;
  name: string;
  saved: "up" | "down" | undefined;
}) {
  const [pending, setPending] = useState<PhraseReviewEdit | null>(null);
  const [failed, setFailed] = useState<PhraseReviewEdit | null>(null);
  const lastVote = useRef<HTMLButtonElement>(null);
  const locked = tools.disabled || !!pending;
  const vote = pending ? pending.vote : saved;
  const comments = tools.comments.get(id) ?? 0;
  async function submit(change: PhraseReviewEdit) {
    if (locked) return;
    setPending(change);
    setFailed(null);
    const isSaved = await tools.save(change);
    setPending(null);
    if (!isSaved) setFailed(change);
  }
  function choose(next: "up" | "down", button: HTMLButtonElement) {
    if (locked) return;
    lastVote.current = button;
    void submit({ id, vote: vote === next ? null : next });
  }
  return (
    <div
      className={cn(
        "mt-1 min-w-0",
        failed ? "col-span-full" : "@min-[34rem]/script:mt-0 @min-[34rem]/script:ml-2",
        !vote &&
          !comments &&
          !pending &&
          !failed &&
          "[@media(hover:hover)_and_(pointer:fine)]:group-[:not(:hover):not(:focus-within)]/phrase:opacity-0",
      )}
    >
      <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
        <IconButton
          size="icon-sm"
          label={`Me gusta ${name}`}
          icon={<ThumbsUp fill={vote === "up" ? "currentColor" : "none"} />}
          className={cn("max-sm:size-10", vote === "up" && "bg-success/10 text-success-foreground")}
          aria-pressed={vote === "up"}
          aria-disabled={locked}
          onClick={(event) => choose("up", event.currentTarget)}
        />
        <IconButton
          size="icon-sm"
          label={`No me gusta ${name}`}
          icon={<ThumbsDown fill={vote === "down" ? "currentColor" : "none"} />}
          className={cn("max-sm:size-10", vote === "down" && "bg-destructive/10 text-destructive")}
          aria-pressed={vote === "down"}
          aria-disabled={locked}
          onClick={(event) => choose("down", event.currentTarget)}
        />
        <IconButton
          size="icon-sm"
          label={`Comentar ${name}`}
          icon={<MessageSquare fill={comments ? "currentColor" : "none"} />}
          className={cn("max-sm:size-10", comments && "text-primary")}
          {...(comments
            ? {
                "aria-description":
                  comments === 1 ? "Tiene un comentario abierto" : `Tiene ${comments} comentarios abiertos`,
              }
            : {})}
          onClick={() => askToComment(id)}
        />
      </div>
      {failed ? (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm" role="alert">
          No se guardó el voto.
          <Button
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => {
              lastVote.current?.focus();
              void submit(failed);
            }}
          >
            <RotateCcw aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      ) : null}
    </div>
  );
}
