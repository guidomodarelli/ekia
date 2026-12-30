/**
 * The comments about the words of the open document: writing one over what is selected, the list with what each needs
 * and the ones that go to Faro together. A comment is resolved by what goes into the text, or by hand.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Ellipsis, MessageSquare, RotateCcw, Sparkles } from "lucide-react";
import { newContentId } from "../../comun/content-id.ts";
import { MAX_COMMENT_LENGTH, MAX_COMMENTS_PER_REQUEST, openComments } from "../../comun/document-comments.ts";
import type { CommentDraft, CommentEdit, LocatedComment } from "../../comun/document-comments.ts";
import { protectedText, type Protection } from "../../comun/protections.ts";
import type { DocumentHistory } from "../../comun/revisions.ts";
import { DESCRIPTION_FIELD } from "../../comun/script-review.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { AutoGrowTextarea, Checkbox, Label } from "../../ui/fields.tsx";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../ui/popover.tsx";
import { notify } from "../../ui/toaster.tsx";
import { useApi } from "../api/api-context.tsx";
import { reasonForPerson } from "../components/api-error-notice.tsx";
import { historyKeys, historyQuery, type HistoryTarget } from "../history/history-queries.ts";

/** Who wrote it, as the person reads it. */
const AUTHOR_LABELS = { person: "Vos", claude: "Faro" } as const;

/** The comments of a document and how to change them. Each change answers with the whole list. */
export function useComments(target: HistoryTarget, lastAnswer: string | undefined) {
  const api = useApi();
  const queryClient = useQueryClient();
  const history = useQuery(historyQuery(api, target));
  const route = api.rpc.api.history[":kind"][":id"].comments;
  const param = { kind: target.kind, id: target.id };
  const { kind, id } = target;
  // Faro may have answered in the comments it left open
  useEffect(() => {
    if (lastAnswer) void queryClient.invalidateQueries({ queryKey: historyKeys.list({ kind, id }) });
  }, [queryClient, kind, id, lastAnswer]);
  const settled = async ({ comments }: { comments: LocatedComment[] }) => {
    const queryKey = historyKeys.list(target);
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<DocumentHistory>(queryKey, (known) => known && { ...known, comments });
  };
  const add = useMutation({
    mutationFn: (json: CommentDraft) => api.call(route.$post({ param, json })),
    onSuccess: async (answer) => {
      await settled(answer);
      // the first comment about a text keeps it as a version
      void queryClient.invalidateQueries({ queryKey: historyKeys.list(target) });
    },
  });
  const reply = useMutation({
    mutationFn: ({ comment, ...json }: { comment: string; id: string; text: string }) =>
      api.call(route[":comment"].replies.$post({ param: { ...param, comment }, json })),
    onSuccess: settled,
  });
  const edit = useMutation({
    mutationFn: ({ comment, json }: { comment: string; json: CommentEdit }) =>
      api.call(route[":comment"].$put({ param: { ...param, comment }, json })),
    onSuccess: settled,
  });
  const remove = useMutation({
    mutationFn: (comment: string) => api.call(route[":comment"].$delete({ param: { ...param, comment } })),
    onSuccess: settled,
  });
  return { comments: history.data?.comments ?? [], add, reply, edit, remove };
}

type Comments = ReturnType<typeof useComments>;

const failed = (what: string) => (error: unknown) => {
  notify.error(`${what}: ${reasonForPerson(error)}`);
};

/** A box for a comment or an answer. Escape and «Cancelar» leave it, and ⌘/Ctrl + Enter saves. */
export function CommentForm({
  autoFocus = false,
  id,
  label,
  value,
  onChange,
  save,
  saving,
  onSave,
  onCancel,
}: {
  id?: string;
  autoFocus?: boolean;
  label: string;
  value: string;
  onChange: (text: string) => void;
  save: string;
  saving: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const ownId = useId();
  const boxId = id ?? ownId;
  const text = value.trim();
  const submit = () => {
    if (text && !saving) onSave(text);
  };
  return (
    <form
      aria-label={label}
      className="mb-2 grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          submit();
        }
        if (event.key !== "Escape" || saving) return;
        event.stopPropagation();
        event.preventDefault();
        onCancel();
      }}
    >
      <Label htmlFor={boxId}>{label}</Label>
      <AutoGrowTextarea
        readOnly={saving}
        id={boxId}
        autoFocus={autoFocus}
        value={value}
        maxLength={MAX_COMMENT_LENGTH}
        className="max-h-40 min-h-16 text-base sm:text-sm"
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!text || saving}>
          {saving ? "Guardando…" : save}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export interface CommentActions {
  /** Shows the words in the document. */
  onShow: (comment: LocatedComment) => void;
  /** Opens the version it was written on. */
  onVersion: (revision: number) => void;
  onAlternatives: (comment: LocatedComment) => void;
  /** Sends them to Faro together. Answers whether they were sent. */
  onResolve: (comments: string[]) => Promise<boolean>;
}

/** «Comentarios (3)», with the open ones first. */
export function DocumentComments({
  comments: { comments, reply, edit, remove },
  protections,
  asked,
  disabled,
  actions,
}: {
  comments: Comments;
  protections: readonly Protection[];
  /** The ones Faro is already looking at. */
  asked: ReadonlySet<string>;
  /** Faro cannot be asked now. */
  disabled: boolean;
  actions: CommentActions;
}) {
  const [shown, setShown] = useState(false);
  /** The ones that are not as they came: out of the request, or in it for the answers to a reading. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const replyError = useRef<string | number | null>(null);
  const resolvedSummary = useRef<HTMLElement>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const returnToMenu = useRef<string | null>(null);
  const focusReply = useRef<string | null>(null);
  const replyAttempt = useRef<{ comment: string; text: string; id: string } | null>(null);
  const [writing, setWriting] = useState<{ id: string; what: "reply" | "edit" | "remove"; text: string } | null>(null);
  useEffect(() => {
    if (writing?.what !== "remove") return;
    // Wait for the menu's focus trap to release the keyboard.
    const frame = requestAnimationFrame(() => cancelRemoval.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [writing]);
  const open = openComments(comments);
  // El resultado de la mutación puede llegar antes de que React monte el resumen.
  const [focusResolved, setFocusResolved] = useState(false);
  useEffect(() => {
    if (!focusResolved || (shown && open.length)) return;
    if (shown) resolvedSummary.current?.focus();
    setFocusResolved(false);
  }, [focusResolved, shown, open.length]);
  if (!comments.length) return null;
  const resolved = comments.filter((comment) => comment.resolved);
  const canAsk = ({ id, field }: LocatedComment) => field !== null && !asked.has(id);
  // an answer to a reading asks for nothing until the person says so
  const isChosen = (comment: LocatedComment) => canAsk(comment) && left.has(comment.id) === !!comment.observation;
  const chosen = open.filter(isChosen).slice(0, MAX_COMMENTS_PER_REQUEST);
  const saving = reply.isPending || edit.isPending || remove.isPending;
  const done = { onSuccess: () => setWriting(null) };

  const resolve = (comment: LocatedComment, isResolved: boolean) =>
    edit.mutate(
      { comment: comment.id, json: { resolved: isResolved } },
      {
        onSuccess: () => {
          if (isResolved && open.length === 1) setFocusResolved(true);
        },
        onError: failed(isResolved ? "No se pudo resolver" : "No se pudo reabrir"),
      },
    );

  function clearReplyError() {
    if (replyError.current !== null) notify.dismiss(replyError.current);
    replyError.current = null;
  }

  function cancelDelete(id: string) {
    returnToMenu.current = id;
    setWriting(null);
  }

  function form({ id }: LocatedComment): ReactNode {
    if (writing?.id !== id) return null;
    const { what, text } = writing;
    if (what === "remove")
      return (
        <div role="group" aria-label="Borrar el comentario" className="flex flex-wrap items-center gap-2 text-sm">
          <span>¿Lo borrás con sus respuestas?</span>
          <Button
            variant="destructive"
            size="xs"
            disabled={saving}
            onClick={() => remove.mutate(id, { ...done, onError: failed("No se pudo borrar") })}
          >
            Borrar
          </Button>
          <Button ref={cancelRemoval} variant="outline" size="xs" disabled={saving} onClick={() => cancelDelete(id)}>
            Cancelar
          </Button>
        </div>
      );
    const isReply = what === "reply";
    function sendReply(next: string) {
      const previous = replyAttempt.current;
      const payload =
        previous?.comment === id && previous.text === next ? previous : { comment: id, id: newContentId(), text: next };
      replyAttempt.current = payload;
      clearReplyError();
      reply.mutate(payload, {
        onSuccess: () => {
          replyAttempt.current = null;
          focusReply.current = id;
          done.onSuccess();
        },
        onError: (error) => {
          replyError.current = notify.error(`No se pudo responder: ${reasonForPerson(error)}`);
        },
      });
    }
    return (
      <CommentForm
        autoFocus
        label={isReply ? "Tu respuesta" : "Tu comentario"}
        value={text}
        onChange={(next) => setWriting({ id, what, text: next })}
        save={isReply ? "Responder" : "Guardar"}
        saving={saving}
        onSave={(next) =>
          isReply
            ? sendReply(next)
            : edit.mutate(
                { comment: id, json: { text: next } },
                { ...done, onError: failed("No se pudo guardar el comentario") },
              )
        }
        onCancel={() => {
          if (isReply) {
            clearReplyError();
            focusReply.current = id;
          }
          replyAttempt.current = null;
          setWriting(null);
        }}
      />
    );
  }

  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="shrink-0 text-xs">
          <MessageSquare aria-hidden />
          <span>
            <span aria-live="polite" aria-atomic="true">
              <span className="max-[480px]:sr-only">Comentarios</span> ({open.length})
            </span>
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-96 max-w-[calc(100vw-1.5rem)]"
        // a box inside takes Escape first
        onEscapeKeyDown={(event) => {
          if (writing) event.preventDefault();
          if (writing?.what === "remove" && !saving) cancelDelete(writing.id);
        }}
      >
        <h3 className="m-0 text-sm font-medium">Comentarios</h3>
        {open.length ? (
          <ul aria-label="Comentarios abiertos" className="m-0 grid list-none gap-4 p-0">
            {open.map((comment) => (
              <li key={comment.id} className="flex items-start gap-2">
                <Checkbox
                  className="mt-0.5"
                  aria-label={`Elegir el comentario «${comment.text}»`}
                  disabled={!canAsk(comment)}
                  checked={isChosen(comment)}
                  onCheckedChange={(checked) =>
                    setLeft((current) => {
                      const next = new Set(current);
                      if ((checked === true) === !comment.observation) next.delete(comment.id);
                      else next.add(comment.id);
                      return next;
                    })
                  }
                />
                <div className="grid min-w-0 flex-1 gap-1">
                  <CommentText comment={comment} />
                  <CommentNotes
                    comment={comment}
                    comments={comments}
                    protections={protections}
                    asked={asked.has(comment.id)}
                  />
                  {form(comment) ?? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setShown(false);
                          if (comment.field === null) actions.onVersion(comment.revision);
                          else actions.onShow(comment);
                        }}
                      >
                        {comment.field === null ? `Ver V${comment.revision}` : "Ver en el texto"}
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        ref={(node) => {
                          if (node && focusReply.current === comment.id) {
                            focusReply.current = null;
                            node.focus();
                          }
                        }}
                        onClick={() => setWriting({ id: comment.id, what: "reply", text: "" })}
                      >
                        Responder
                      </Button>
                      <Button variant="outline" size="xs" disabled={saving} onClick={() => resolve(comment, true)}>
                        <Check aria-hidden />
                        Resolver
                      </Button>
                      <Menu>
                        <MenuTrigger asChild>
                          <IconButton
                            size="icon-xs"
                            ref={(node) => {
                              if (node && returnToMenu.current === comment.id) {
                                returnToMenu.current = null;
                                node.focus();
                              }
                            }}
                            label={`Más para el comentario «${comment.text}»`}
                            icon={<Ellipsis />}
                          />
                        </MenuTrigger>
                        <MenuContent align="end" onCloseAutoFocus={(event) => writing && event.preventDefault()}>
                          <MenuItem
                            disabled={disabled || comment.field === null}
                            onSelect={() => {
                              setShown(false);
                              actions.onAlternatives(comment);
                            }}
                          >
                            Pedir alternativas
                          </MenuItem>
                          {comment.author === "person" ? (
                            <MenuItem onSelect={() => setWriting({ id: comment.id, what: "edit", text: comment.text })}>
                              Editar
                            </MenuItem>
                          ) : null}
                          <MenuItem
                            variant="destructive"
                            onSelect={() => setWriting({ id: comment.id, what: "remove", text: "" })}
                          >
                            Borrar
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">No quedan comentarios abiertos.</p>
        )}
        {resolved.length ? (
          <details>
            <summary ref={resolvedSummary} className="cursor-pointer text-sm text-muted-foreground">
              Resueltos ({resolved.length})
            </summary>
            <ul aria-label="Comentarios resueltos" className="m-0 mt-2 grid list-none gap-3 p-0">
              {resolved.map((comment) => (
                <li key={comment.id} className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <CommentText comment={comment} />
                    <p className="m-0 text-xs text-muted-foreground">
                      {comment.resolved?.revision ? `Resuelto en V${comment.resolved.revision}` : "Lo resolviste vos"}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={saving}
                    aria-label={`Reabrir el comentario «${comment.text}»`}
                    onClick={() => resolve(comment, false)}
                  >
                    <RotateCcw aria-hidden />
                    Reabrir
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {open.some(canAsk) ? (
          <div className="sticky bottom-0 bg-popover pt-1">
            <Button
              size="sm"
              disabled={disabled || !chosen.length}
              onClick={async () => {
                if (await actions.onResolve(chosen.map(({ id }) => id))) setShown(false);
              }}
            >
              <Sparkles aria-hidden />
              {chosen.length ? `Resolver ${chosen.length} con Faro` : "Elegí qué resolver con Faro"}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/** The words, what was said about them and the answers. */
function CommentText({
  comment: { author, place, quote, text, revision, replies, observation },
}: {
  comment: LocatedComment;
}) {
  return (
    <div className="grid gap-1 text-sm [overflow-wrap:anywhere]">
      <p className="m-0 line-clamp-2 text-xs text-muted-foreground">
        {place.name} · V{revision} · «{quote}»
      </p>
      {observation ? (
        <p className="m-0 text-xs text-muted-foreground">Le respondés a la lectura: «{observation.reason}»</p>
      ) : null}
      <p className="m-0 whitespace-pre-wrap">
        <span className="font-medium">{AUTHOR_LABELS[author]}:</span> {text}
      </p>
      {replies.map((one) => (
        <p key={one.id} className="m-0 border-l-2 border-border pl-2 whitespace-pre-wrap">
          <span className="font-medium">{AUTHOR_LABELS[one.author]}:</span> {one.text}
        </p>
      ))}
    </div>
  );
}

/** What to know before asking for it. */
function CommentNotes({
  comment: { field, overlaps, place, protections: touched, revision },
  comments,
  protections,
  asked,
}: {
  comment: LocatedComment;
  comments: readonly LocatedComment[];
  protections: readonly Protection[];
  asked: boolean;
}) {
  const others = comments.filter(({ id }) => overlaps.includes(id)).map(({ text }) => `«${text}»`);
  const locked = protections.filter(({ id }) => touched.includes(id)).map(protectedText);
  const anchor =
    place.field === DESCRIPTION_FIELD
      ? `Respuesta sobre la descripción de la V${revision}.`
      : field === null
        ? `Esas palabras cambiaron. El comentario quedó en V${revision}.`
        : "";
  const notes = [
    ...(asked ? ["Faro lo está viendo."] : []),
    ...(anchor ? [anchor] : []),
    ...(others.length ? [`Habla de lo mismo que ${others.join(" y ")}. Fijate que no pidan cosas distintas.`] : []),
    ...(locked.length ? [`Toca algo que protegiste: ${locked.join(" y ")}.`] : []),
  ];
  return notes.length ? (
    <ul className="m-0 grid list-none gap-0.5 p-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  ) : null;
}
