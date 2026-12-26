/**
 * Per-phrase review controls shared by Guiones and Lite. Saves never include the script text.
 * @module phrase-review
 */
import { useId, useRef, useState } from "react";
import { Check, MessageSquare, RotateCcw, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { cn } from "cn";
import { MAX_PHRASE_COMMENT_LENGTH, type PhraseFeedback, type PhraseReviewEdit } from "../../../comun/script-review.ts";
import { tooLong } from "../../../comun/length-limits.ts";
import { plainTextOf } from "./script-text.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";

export interface ReviewTools {
  scriptId: string;
  values: Record<string, PhraseFeedback> | undefined;
  disabled: boolean;
  /** Resolves once the editor has reconciled the version and its feedback. */
  save: (change: PhraseReviewEdit) => Promise<boolean>;
}

interface ReviewProps {
  tools: ReviewTools | undefined;
  id: string;
  name: string;
  text: string;
  /** Editors supply the last confirmed wording. Lite renders saved text directly. */
  savedText?: string;
  /** Repeated alternatives have distinct drafts even when their text is identical. */
  previousOptions?: readonly string[];
}

/** Keep a draft through a conflict reload in this tab only, never on a replacement phrase. */
function readDraft(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch (error) {
    console.warn("PhraseReview:readDraft no se pudo recuperar el borrador de esta pestaña", error);
    return null;
  }
}

function writeDraft(key: string, comment: string | null) {
  try {
    if (comment === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, comment);
  } catch (error) {
    console.warn("PhraseReview:writeDraft el comentario solo se conserva en la pantalla abierta", error);
  }
}

/** Only mounts the interactive controls while this nonempty phrase is in review. */
export function PhraseReview({ tools, id, name, text, savedText = text, previousOptions = [] }: ReviewProps) {
  if (!tools || !text.trim()) return null;
  const wording = plainTextOf(text);
  const occurrence = previousOptions.filter((option) => plainTextOf(option) === wording).length;
  // Hooks and closings move. Body lines have fixed positions and may repeat.
  const group = id.startsWith("body-") ? id : id.split("-")[0];
  const draftKey = `script-review:${tools.scriptId}:${group}:${occurrence}:${wording}`;
  return (
    <ReviewRow key={draftKey} draftKey={draftKey} tools={tools} id={id} text={text} name={name} savedText={savedText} />
  );
}

function ReviewRow({
  tools,
  id,
  name,
  text,
  savedText,
  draftKey,
}: ReviewProps & { tools: ReviewTools; draftKey: string }) {
  const errorId = useId();
  const feedback = plainTextOf(text) === plainTextOf(savedText) ? tools.values?.[id] : undefined;
  const confirmed = feedback?.comment ?? "";
  const [draft, setDraft] = useState(() => readDraft(draftKey));
  const [pending, setPending] = useState<PhraseReviewEdit | null>(null);
  const [failed, setFailed] = useState<PhraseReviewEdit | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const lastVote = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(draft !== null);
  const locked = tools.disabled || !!pending;
  const vote = pending && "vote" in pending ? pending.vote : feedback?.vote;
  const value = draft ?? confirmed;
  const lengthError = tooLong(value.trim(), MAX_PHRASE_COMMENT_LENGTH, "El comentario");
  const changed = editing && !lengthError && value.trim() !== confirmed;
  function closeComment() {
    setDraft(null);
    setEditing(false);
    writeDraft(draftKey, null);
    setFailed(null);
    opener.current?.focus();
  }
  async function submit(change: PhraseReviewEdit) {
    if (locked) return;
    setPending(change);
    setFailed(null);
    const saved = await tools.save(change);
    setPending(null);
    if (!saved) setFailed(change);
    else if ("comment" in change) closeComment();
  }
  function choose(next: "up" | "down", button: HTMLButtonElement) {
    if (locked) return;
    lastVote.current = button;
    void submit({ id, vote: vote === next ? null : next });
  }
  return (
    <div className="mt-1 min-w-0">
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
          ref={opener}
          size="icon-sm"
          label={confirmed ? `Editar comentario sobre ${name}` : `Comentar ${name}`}
          icon={<MessageSquare />}
          className={cn("max-sm:size-10", (editing || !!confirmed) && "text-primary")}
          aria-expanded={editing}
          aria-disabled={locked}
          onClick={() => {
            if (!locked) setEditing(!editing);
          }}
        />
      </div>
      {confirmed && !editing ? (
        <p className="mt-1 border-l-2 border-primary/40 pl-3 text-sm whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
          {confirmed}
        </p>
      ) : null}
      {editing ? (
        <div className="mt-1 grid min-w-0 gap-2">
          <AutoGrowTextarea
            autoFocus
            aria-label={`Comentario sobre ${name}`}
            placeholder="¿Qué cambiarías de esta frase?"
            aria-invalid={!!lengthError}
            aria-describedby={lengthError ? errorId : undefined}
            className="min-h-16 text-base sm:text-sm"
            readOnly={!!pending}
            value={value}
            onChange={(event) => {
              const comment = event.currentTarget.value;
              setDraft(comment);
              writeDraft(draftKey, comment);
              setFailed(null);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" && !pending) {
                event.preventDefault();
                closeComment();
              }
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && changed) {
                event.preventDefault();
                void submit({ id, comment: value });
              }
            }}
          />
          {lengthError ? (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {lengthError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void submit({ id, comment: value })} disabled={locked || !changed}>
              <Check aria-hidden="true" />
              {value.trim() || !confirmed ? "Guardar comentario" : "Borrar comentario"}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!pending} onClick={closeComment}>
              <X aria-hidden="true" />
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}
      {failed ? (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm" role="alert">
          {"vote" in failed ? "No se guardó el voto." : "No se guardó el comentario."}
          <Button
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => {
              ("vote" in failed ? lastVote : opener).current?.focus();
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
