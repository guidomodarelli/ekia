/**
 * The conversation with Faro about the open document, the same under an idea and under a script. It is always at the
 * bottom of the screen, over the on-screen keyboard: who answers and about what, Faro's last answer and the box. The
 * rest of the conversation unfolds upwards.
 *
 * A message goes only to the assistant named above the box and nothing is sent again without the person asking. What
 * they were writing, the words they had selected and the unfolded conversation stay with each document.
 */
import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  GitCompare,
  Info,
  MessageCircle,
  MessageSquarePlus,
  RotateCcw,
  Undo2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { cn } from "cn";
import { SEAT_ATTRIBUTE } from "../../attentive-dock/install.ts";
import { ASSISTANT_PROVIDERS, providerOf, type AssistantProvider } from "../../comun/assistant-provider.ts";
import { describeNextAssistant, type AttentiveResponse } from "../../comun/attentive-status.ts";
import { CHAT_MODES, type ChatMode } from "../../comun/chat-modes.ts";
import { newContentId } from "../../comun/content-id.ts";
import {
  threadMessages,
  cancelledMessages,
  waitingMessages,
  type ChatMessage,
  type ChatMessageDraft,
} from "../../comun/document-chat.ts";
import { descriptionReply, type LocatedComment } from "../../comun/document-comments.ts";
import type { ProtectionMode } from "../../comun/protections.ts";
import type { RevisionContent } from "../../comun/revisions.ts";
import { instructionsMessage, readInstruction } from "../../comun/spoken-instructions.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover.tsx";
import { useCompactLayout } from "../../ui/responsive.ts";
import { notify } from "../../ui/toaster.tsx";
import { reasonForPerson } from "../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../components/claude-attentive-dock.tsx";
import { DictatedBox, type DictatedBoxTexts } from "../components/dictated-box.tsx";
import { IS_PHONE } from "../lib/device.ts";
import { formatScriptDate } from "../routes/preproduction/script-text.ts";
import { activeThread, readDraft, saveDraft, withoutSent, type ChatDocument, type ChatDraft } from "./chat-draft.ts";
import { HeaderActions } from "../components/sidebar-layout.tsx";
import { ChatCommandMenu, ChatCommandList, commandOptionId } from "./chat-command-menu.tsx";
import { commandsFor, QUICK_REQUESTS, REVIEW_COMMAND, withCommand, type ChatCommand } from "./chat-commands.ts";
import { ChatModeLine, readsEverything } from "./chat-mode-line.tsx";
import { CommentForm, DocumentComments, useComments } from "./document-comments.tsx";
import { DocumentPreferencesPanel } from "./document-preferences.tsx";
import { chosenOf, InstructionList, SplitOffer } from "./instruction-list.tsx";
import {
  MeaningForm,
  ProtectedTexts,
  ProtectedTimeNotice,
  useProtections,
  type TimeLimit,
} from "./protected-texts.tsx";
import { SELECTION_REQUESTS, SelectionActions } from "./selection-actions.tsx";
import {
  OBSERVATION_EVENT,
  selectedIn,
  showWords,
  wordsIn,
  type ObservationRequest,
  type OpenText,
  type Selected,
} from "./selection-place.ts";
import { DESCRIPTION_FIELD } from "../../comun/script-review.ts";
import { SelectionComment } from "./selection-comment.tsx";
import { useChatDock } from "./use-chat-dock.ts";
import { useShortcuts } from "../shortcuts/use-shortcuts.ts";

/** Who wrote each message, as the person reads it. */
const AUTHOR_LABELS = { person: "Vos", claude: "Faro" } as const;

const MESSAGE_TEXTS: DictatedBoxTexts = {
  form: "Mensaje para Faro",
  box: "Tu mensaje para Faro",
  placeholder: "Preguntale a Faro…",
  dictate: "Dictar el mensaje",
  send: "Mandar",
  enter: "manda",
  sending: "Mandando…",
  notices: {
    listening: "Te escucho…",
    holding: "Decile a Faro qué necesitás. Soltá cuando termines.",
    transcribing: "Pasando a texto…",
    review: "Revisá el mensaje y mandalo.",
  },
};

export const CHAT_TEXTS = {
  answering: "Faro está contestando…",
  off: "Faro está apagado. Prendelo para que te responda.",
  unknown: "Buscando a Faro… Podés ir escribiendo.",
  cancelled: "Cancelaste este mensaje.",
} as const;

/** What the person reads while a message waits. A session that expired says how to recover it. */
export function chatWaitText(response: AttentiveResponse | null): string {
  const { estado, detalle } = describeNextAssistant(response);
  if (estado === "off") return CHAT_TEXTS.off;
  if (estado === "arranca" && response?.provider === "codex") return detalle;
  return estado === "vivo" || estado === "trab" || estado === "arranca" ? CHAT_TEXTS.answering : detalle;
}

/** The proposals Faro made about the open document. */
export interface ChatProposals {
  /** The ones without a decision, or undefined until they are known. */
  pending: ReadonlySet<string> | undefined;
  onOpen: (proposal: string) => void;
  /** Opens a version, for what is not in the text any more. */
  onVersion: (revision: number) => void;
  /** Opens the versions, to compare them. */
  onVersions: () => void;
}

/** What the page does with the conversation. Each one answers the conversation as Reloop has it now. */
export interface ChatActions {
  send: (message: ChatMessageDraft) => Promise<unknown>;
  cancel: (thread?: string) => Promise<unknown>;
  askAgain: (provider: AssistantProvider, thread?: string) => Promise<unknown>;
  /** Waits until Reloop has what the person has just written. */
  settled?: () => Promise<unknown>;
  /** Asks Reloop for the conversation again. */
  refresh: () => void;
}

type Pending = "send" | "cancel" | "again" | "protect" | "comment" | null;

const FAILURES: Record<Exclude<Pending, null>, string> = {
  send: "No se pudo confirmar el envío",
  cancel: "No se pudo cancelar",
  again: "No se pudo volver a pedir",
  protect: "No se pudo proteger",
  comment: "No se pudo guardar el comentario",
};

const LONG_PHRASE = "Esa frase es muy larga para comentarla entera. Elegí las palabras en el texto.";

const formatMessageDate = (at: string) => formatScriptDate(Date.parse(at) / 1000);

function Message({
  message,
  informal,
  proposals,
  short = false,
  currentProvider,
}: {
  message: ChatMessage;
  /** It answers a critique, which is never the formal reading. */
  informal: boolean;
  proposals: ChatProposals;
  short?: boolean;
  currentProvider?: ChatMessage["provider"] | null;
}) {
  const { proposal } = message;
  const byFaro = message.author === "claude";
  return (
    <div className={cn(byFaro && "border-l-2 border-primary pl-3")}>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        {byFaro ? <Sparkles aria-hidden className="size-3.5 text-primary" /> : null}
        <span className={cn("font-medium", byFaro ? "text-primary" : "text-foreground")}>
          {AUTHOR_LABELS[message.author]}
        </span>
        <time dateTime={message.at}>{formatMessageDate(message.at)}</time>
        {message.provider && message.provider !== currentProvider ? (
          <span>· {ASSISTANT_PROVIDERS[message.provider]}</span>
        ) : null}
        {message.mode ? <span>· {CHAT_MODES[message.mode].label}</span> : null}
        {message.clarify ? <span>· necesita una precisión</span> : null}
        {informal ? <span>· opinión informal</span> : null}
        {byFaro && message.provider === "codex" && message.requestedModel ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                className="h-auto min-h-6 max-w-full gap-1 px-0.5 text-left font-normal whitespace-normal [overflow-wrap:anywhere]"
              >
                {message.requestedModel} solicitado
                <Info aria-hidden />
              </Button>
            </PopoverTrigger>
            <PopoverContent aria-label="Modelo solicitado" side="top" className="[overflow-wrap:anywhere]">
              {message.requestedEffort ? <p>Esfuerzo solicitado: {message.requestedEffort}.</p> : null}
              <p>Codex no confirmó qué modelo respondió.</p>
            </PopoverContent>
          </Popover>
        ) : null}
        {message.cancelled ? <span>· cancelado</span> : null}
      </p>
      {message.quote ? (
        <p className="mt-1 text-[13.5px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
          {message.place ? `${message.place.name}: ` : "Sobre "}«{message.quote}»
        </p>
      ) : null}
      {message.comments?.length ? (
        <p className="mt-1 text-[13.5px] leading-snug text-muted-foreground">
          Sobre {message.comments.length === 1 ? "un comentario" : `${message.comments.length} comentarios`}
        </p>
      ) : null}
      <p
        className={cn(
          "mt-1 text-[14.5px] leading-[1.5] whitespace-pre-wrap [overflow-wrap:anywhere]",
          short && "line-clamp-3",
          message.cancelled && "text-muted-foreground",
        )}
      >
        {message.text}
      </p>
      {!proposal ? null : proposals.pending && !proposals.pending.has(proposal) ? (
        <p className="mt-1 text-[13px] text-muted-foreground">Ya resolviste esta propuesta.</p>
      ) : (
        <Button variant="outline" size="sm" className="mt-1.5" onClick={() => proposals.onOpen(proposal)}>
          <GitCompare aria-hidden />
          Ver el cambio
        </Button>
      )}
    </div>
  );
}

/**
 * The chat. Give it `key={kind + id}`: each document starts from what it had.
 *
 * @param props the document (`title` and `version` say it to the person, `regionId` is the element with its text), its
 *   conversation (undefined until it arrives), what to do, `autoFocus` when the person has just asked to write,
 *   `controlKey` when ⌃ Control dictates here, and `onClose` where the document can stay without a conversation.
 */
export function DocumentChat({
  document: target,
  title,
  version,
  regionId,
  openText,
  content,
  limit,
  proposals,
  messages: allMessages,
  loadError,
  actions,
  controlKey,
  autoFocus = false,
  boxId,
  onClose,
  className,
}: {
  document: ChatDocument;
  title: string;
  version: string;
  regionId: string;
  /** What tells where a selection is in the document. */
  openText: Omit<OpenText, "kind">;
  /** The text on screen, by its fields. */
  content: RevisionContent;
  /** How long a script can be, when the person chose it. */
  limit?: TimeLimit | undefined;
  proposals: ChatProposals;
  messages: ChatMessage[] | undefined;
  loadError?: unknown;
  actions: ChatActions;
  controlKey: boolean;
  autoFocus?: boolean;
  boxId: string;
  onClose?: () => void;
  className?: string;
}) {
  const { kind, id } = target;
  const [draft, setDraft] = useState(() => readDraft(target));
  const [pending, setPending] = useState<Pending>(null);
  const [failure, setFailure] = useState<{ what: Pending; reason: string; requestId: string | undefined } | null>(null);
  const [meaning, setMeaning] = useState(false);
  const protections = useProtections(target);
  const conversation = activeThread(draft, allMessages);
  const messages = allMessages && threadMessages(allMessages, conversation.thread);
  const lastAnswer = messages?.filter(({ author }) => author === "claude").at(-1);
  const comments = useComments(target, lastAnswer?.id);
  const commentBoxId = `${boxId}-comment`;
  const response = useAttentiveResponse();
  const provider = response ? providerOf(response) : null;
  const compact = useCompactLayout();
  const [anchor, setAnchor] = useState<Range | null>(null);
  const chat = useRef<HTMLElement | null>(null);
  const scroller = useRef<HTMLOListElement | null>(null);
  const mounted = useRef(false);
  /** The comment and the request being sent, to repeat them as the same ones when their answer was lost. */
  const commentAttempt = useRef<{ key: string; id: string } | null>(null);
  const requestAttempt = useRef<{ key: string; id: string } | null>(null);
  const waiting = messages && provider ? waitingMessages(messages) : [];
  useChatDock(chat);

  function change(next: (draft: ChatDraft) => ChatDraft): void {
    // what was dictated can arrive when the person is already in another document
    if (!mounted.current) return saveDraft({ kind, id }, next(readDraft({ kind, id })));
    setDraft((current) => {
      const changed = next(current);
      if (changed !== current) saveDraft({ kind, id }, changed);
      return changed;
    });
  }

  /** Leaves the person writing about those words. */
  function openComment({ quote, place }: Selected, observation?: ChatDraft["observation"]): void {
    if (draft.comment?.trim()) {
      notify.info("Guardá o cancelá el comentario antes de elegir otra frase.");
      window.document.getElementById(commentBoxId)?.focus();
      return;
    }
    if (observation) setAnchor(null);
    flushSync(() => {
      setMeaning(false);
      change((current) => ({ ...current, quote, place, observation, comment: current.comment ?? "" }));
    });
    window.document.getElementById(commentBoxId)?.focus();
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // the words selected in the document stay while the person writes about them
  const onSelection = useEffectEvent(() => {
    if (draft.comment?.trim() || document.activeElement?.matches("[data-comment-selection]")) return;
    const selected = selectedIn(regionId, { kind, ...openText });
    if (draft.comment !== undefined && !selected?.place) return;
    setAnchor(selected?.place ? window.getSelection()!.getRangeAt(0).cloneRange() : null);
    if (!selected) return;
    change((current) =>
      !selected.quote && !current.quote
        ? current
        : { ...current, quote: selected.quote, place: selected.place, observation: undefined },
    );
  });
  useEffect(() => {
    // Changing the dock height during a drag moves the last lines out from under the pointer.
    let selecting = false;
    const start = (event: MouseEvent) => {
      selecting =
        event.button === 0 &&
        event.target instanceof Node &&
        !!document.getElementById(regionId)?.contains(event.target);
    };
    const listen = () => {
      if (!selecting) onSelection();
    };
    const finish = () => {
      if (!selecting) return;
      selecting = false;
      onSelection();
    };
    document.addEventListener("mousedown", start, true);
    document.addEventListener("selectionchange", listen);
    window.addEventListener("mouseup", finish, true);
    window.addEventListener("blur", finish);
    window.addEventListener("dragend", finish);
    return () => {
      document.removeEventListener("mousedown", start, true);
      document.removeEventListener("selectionchange", listen);
      window.removeEventListener("mouseup", finish, true);
      window.removeEventListener("blur", finish);
      window.removeEventListener("dragend", finish);
    };
  }, [regionId]);

  // the answer to a send was lost, but Reloop has the message
  const attemptId = draft.attempt?.id;
  const arrived = !!attemptId && !!messages?.some((message) => message.id === attemptId);
  const onArrived = useEffectEvent(() => {
    change(withoutSent);
    setFailure(null);
  });
  useEffect(() => {
    if (arrived) onArrived();
  }, [arrived]);

  // A request from a reading has its own ID and never owns the text in the box.
  useEffect(() => {
    const failedRequest = failure?.requestId;
    if (!failedRequest || !messages?.some((message) => message.id === failedRequest)) return;
    if (requestAttempt.current?.id === failedRequest) requestAttempt.current = null;
    setFailure(null);
  }, [failure, messages]);

  const count = messages?.length ?? 0;
  const started = !!draft.newThread && count > 0;
  const finishStart = useEffectEvent(() => change((current) => ({ ...current, newThread: undefined })));
  useEffect(() => {
    if (started) finishStart();
  }, [started]);
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [count, draft.unfolded]);

  async function run(
    what: Exclude<Pending, null>,
    action: () => Promise<unknown>,
    requestId?: string,
  ): Promise<boolean> {
    setPending(what);
    setFailure(null);
    try {
      await action();
      setPending(null);
      return true;
    } catch (actionError) {
      const reason = `${FAILURES[what]}: ${reasonForPerson(actionError)}`;
      // the person is already in another document
      if (mounted.current) setFailure({ what, reason, requestId });
      else notify.error(reason);
      setPending(null);
      actions.refresh();
      return false;
    }
  }

  const focusBox = () => window.document.getElementById(boxId)?.focus();

  // the button that was pressed goes away with the selection: the keyboard stays in the chat
  const fresh = !!draft.newThread && !count;
  const threadLabel = fresh ? "Volver a la conversación anterior" : "Nueva conversación";
  function switchConversation() {
    if (messages && waitingMessages(messages).length) {
      notify.info("Esperá la respuesta de Faro o cancelá el pedido antes de empezar otra conversación.");
      return;
    }
    const newThread = fresh ? undefined : newContentId();
    requestAttempt.current = null;
    setFailure(null);
    change((current) => ({ ...current, newThread, attempt: undefined, unfolded: false, minimizedAnswer: undefined }));
    if (draft.comment !== undefined) window.document.getElementById(commentBoxId)?.focus();
    else focusBox();
  }
  const selected = !!draft.quote;
  const hadSelection = useRef(selected);
  const onSelectionGone = useEffectEvent(() => {
    if (window.document.activeElement === window.document.body && !IS_PHONE) focusBox();
  });
  useEffect(() => {
    if (hadSelection.current && !selected) onSelectionGone();
    hadSelection.current = selected;
  }, [selected]);

  const changeMode = (mode: ChatMode | undefined) => change((current) => ({ ...current, mode }));

  const commandsId = useId();
  const [activeCommand, setActiveCommand] = useState(0);
  /** What was typed when the person closed the list. */
  const [closedAt, setClosedAt] = useState("");
  const commands = draft.text === closedAt ? [] : commandsFor(draft.text);
  const command = commands[Math.min(activeCommand, commands.length - 1)];

  function runCommand(chosen: ChatCommand): void {
    setActiveCommand(0);
    change((current) => withCommand(current, chosen));
    if (chosen.request) focusBox();
    else proposals.onVersions();
  }

  function onCommandKey(event: KeyboardEvent): void {
    if (!command || event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) setActiveCommand((commands.indexOf(command) + step + commands.length) % commands.length);
    else if (event.key === "Enter" && !event.shiftKey) runCommand(command);
    else if (event.key === "Escape") setClosedAt(draft.text);
    else return;
    event.preventDefault();
  }

  const suggestion = messages?.filter(({ proposal }) => proposal && proposals.pending?.has(proposal)).at(-1)?.proposal;
  const showSuggestion = suggestion ? () => proposals.onOpen(suggestion) : undefined;
  useShortcuts({
    edit: draft.quote
      ? () => {
          changeMode("edit");
          focusBox();
        }
      : undefined,
    versions: proposals.onVersions,
    review: () => runCommand(REVIEW_COMMAND),
    next: showSuggestion,
    previous: showSuggestion,
  });

  /**
   * Sends a message about what is selected: what the person wrote, or one of the usual requests.
   *
   * @param before what has to be done first. The message does not go without it.
   * @param elsewhere it also asks for something out of the selection, which is then only what the message talks about.
   * @returns whether Reloop has it.
   */
  async function send(
    text: string,
    chosenMode?: ChatDraft["mode"],
    before?: () => Promise<unknown>,
    elsewhere = false,
  ): Promise<boolean> {
    if (!provider || pending) return false;
    const mode = chosenMode === undefined ? draft.mode : chosenMode;
    const { attempt } = draft;
    const { quote, place } = readsEverything(mode) ? { quote: "", place: undefined } : draft;
    const same = attempt?.text === text && attempt.quote === quote && attempt.mode === mode;
    const sending = { id: same ? attempt.id : newContentId(), text, quote, mode };
    change((current) => ({ ...current, attempt: sending }));
    const about = {
      ...(mode ? { mode } : {}),
      ...(quote ? { quote } : {}),
      ...(quote && place && !elsewhere ? { place } : {}),
    };
    const sent = await run("send", async () => {
      await before?.();
      await actions.send({ id: sending.id, text, provider, ...conversation, ...about });
    });
    // also when the person changed of document meanwhile
    if (sent) change(withoutSent);
    return sent;
  }

  const selection = draft.quote && draft.place ? { field: draft.place.field, quote: draft.quote } : undefined;

  /** Sends the instructions the person chose, once what they want to keep as it is cannot be lost. */
  async function sendInstructions(): Promise<void> {
    const instructions = draft.instructions ?? [];
    const chosen = chosenOf(instructions);
    const left = instructions.filter((one) => !chosen.includes(one) && one.text.trim());
    const read = chosen.map(({ text }) => readInstruction(kind, content, text, selection));
    const locks = read.flatMap((instruction) => instruction.locks);
    const protectFirst = async () => {
      await actions.settled?.();
      // the ones that are already there stay as they are
      for (const lock of locks) await protections.add.mutateAsync({ id: newContentId(), mode: "words", ...lock });
    };
    const elsewhere = read.some(({ keep, fields }) => !keep && fields.some((field) => field !== selection?.field));
    const text = instructionsMessage(chosen.map((one) => one.text));
    if (!(await send(text, draft.mode, locks.length ? protectFirst : undefined, elsewhere)) || !left.length) return;
    notify.undoable(left.length === 1 ? "Quedó 1 sin mandar." : `Quedaron ${left.length} sin mandar.`, () =>
      change((current) => ({ ...current, instructions: [...(current.instructions ?? []), ...left] })),
    );
  }

  /** The list as a single text again, after what was in the box. */
  function joinInstructions(): void {
    flushSync(() =>
      change((current) => ({
        ...current,
        text: [current.text, ...(current.instructions ?? []).map(({ text }) => text)].filter(Boolean).join("\n"),
        instructions: undefined,
      })),
    );
    if (!IS_PHONE) focusBox();
  }

  /** Protects what is selected. The words stay selected when it could not be done. */
  async function protect(mode: ProtectionMode, condition?: string): Promise<void> {
    const { quote, place } = draft;
    if (!place || pending) return;
    const done = await run("protect", async () => {
      await actions.settled?.();
      const about = { field: place.field, quote, ...(condition ? { condition } : {}) };
      await protections.add.mutateAsync({ id: newContentId(), mode, ...about });
    });
    if (!done) return;
    setMeaning(false);
    change((current) => (current.quote === quote ? { ...current, quote: "", place: undefined } : current));
    notify.info(mode === "words" ? "Esas palabras quedan como están." : "Faro va a cuidar esa idea.");
  }

  function closeComment(quote: string) {
    commentAttempt.current = null;
    setAnchor(null);
    if (failure?.what === "comment") setFailure(null);
    change((current) => ({
      ...current,
      comment: undefined,
      observation: undefined,
      ...(current.quote === quote ? { quote: "", place: undefined } : {}),
    }));
  }

  /** Keeps a comment about what is selected. What was written stays when it could not be saved. */
  async function comment(text: string): Promise<void> {
    const { quote, place, observation } = draft;
    if (!place || pending) return;
    const key = JSON.stringify([quote, place, text, observation?.id]);
    const commentId = commentAttempt.current?.key === key ? commentAttempt.current.id : newContentId();
    commentAttempt.current = { key, id: commentId };
    const done = await run("comment", async () => {
      await actions.settled?.();
      await comments.add.mutateAsync({
        id: commentId,
        text,
        quote,
        place,
        ...(observation ? { observation: observation.id } : {}),
      });
    });
    if (!done) return;
    closeComment(quote);
    if (observation) notify.info("Guardaste tu respuesta a la lectura.");
  }

  /** Sends a request that was not written in the box. The same one after a lost answer is the same message. */
  async function ask(request: Omit<ChatMessageDraft, "id" | "provider">): Promise<boolean> {
    if (!provider) notify.error(CHAT_TEXTS.unknown);
    if (!provider || pending) return false;
    if (waiting.some(({ text, quote }) => text === request.text && quote && quote === request.quote)) {
      notify.info("Ya se lo pediste a Faro.");
      return false;
    }
    const key = JSON.stringify(request);
    if (requestAttempt.current?.key !== key) requestAttempt.current = { key, id: newContentId() };
    const { id: messageId } = requestAttempt.current;
    const sent = await run(
      "send",
      () => actions.send({ id: messageId, provider, ...conversation, ...request }),
      messageId,
    );
    if (sent) requestAttempt.current = null;
    return sent;
  }

  const onObservation = useEffectEvent(({ what, field, observation }: ObservationRequest) => {
    const { id: found, reason, fix, quote } = observation;
    // a card or a shot is not in the words: they are only what the message talks about
    const inWords = observation.field === "text";
    const words = field ? wordsIn(regionId, field, inWords ? quote : "", { kind, ...openText }) : null;
    if (what === "answer") {
      const answerTo = field === DESCRIPTION_FIELD ? descriptionReply(quote, openText.stamp) : words;
      if (answerTo?.place) openComment(answerTo, { id: found, reason });
      else notify.error(LONG_PHRASE);
      return;
    }
    const request =
      what === "change"
        ? "Proponeme el cambio que pide esta observación de la lectura."
        : SELECTION_REQUESTS.alternatives.text.replace(".", " que resuelva esta observación de la lectura.");
    const about = inWords && words?.place ? { quote: words.quote, place: words.place } : { quote };
    void ask({ mode: what === "change" ? "edit" : "explore", text: `${request} ${reason} ${fix}`, ...about });
  });
  useEffect(() => {
    const listen = (event: Event) => onObservation((event as CustomEvent<ObservationRequest>).detail);
    window.addEventListener(OBSERVATION_EVENT, listen);
    return () => window.removeEventListener(OBSERVATION_EVENT, listen);
  }, []);

  const resolveComments = (ids: string[]): Promise<boolean> =>
    ask({
      text: ids.length === 1 ? "Resolvé este comentario." : `Resolvé estos ${ids.length} comentarios.`,
      mode: "edit",
      comments: ids,
    });

  function askAlternatives({ text, quote, place }: LocatedComment): Promise<boolean> {
    const { name: _name, ...about } = place;
    const request = `${SELECTION_REQUESTS.alternatives.text} Mi comentario sobre esto: ${text}`;
    return ask({ mode: "explore", text: request, quote, place: about });
  }

  const fragment = readsEverything(draft.mode) ? "" : draft.quote;
  // a message stays with the assistant it was sent to until the person asks the new one
  const elsewhere = waiting.filter((message) => (message.provider ?? provider) !== provider).at(-1)?.provider;
  const here = waiting.some((message) => (message.provider ?? provider) === provider);
  const cancelled = messages ? cancelledMessages(messages).length > 0 : false;
  const critiques = new Set(messages?.flatMap(({ id: asked, mode }) => (mode === "critique" ? [asked] : [])));
  const isInformal = ({ answers = [] }: ChatMessage) => answers.some((asked) => critiques.has(asked));
  const minimized = !!lastAnswer && draft.minimizedAnswer === lastAnswer.id;
  const moved =
    elsewhere && provider
      ? `${here ? "Un mensaje anterior espera a" : "Se lo mandaste a"} ${ASSISTANT_PROVIDERS[elsewhere]} y ahora Faro usa ${ASSISTANT_PROVIDERS[provider]}.`
      : "";
  const quick =
    !!provider &&
    !pending &&
    !waiting.length &&
    !draft.text.trim() &&
    !draft.instructions &&
    draft.comment === undefined &&
    !meaning &&
    messages !== undefined &&
    !loadError;
  function chooseMode(mode: ChatMode | undefined) {
    if (!quick || (mode !== "critique" && mode !== "review")) {
      changeMode(mode);
      return;
    }
    const text = QUICK_REQUESTS[mode];
    // Keep the request available to retry if sending fails.
    change((current) => ({ ...current, mode, text }));
    void send(text, mode);
  }
  const stopInBox = waiting.length > 0 && !draft.text.trim() && !draft.instructions;
  const stopLabel = pending === "cancel" ? "Cancelando…" : "Cancelar";
  const cancelRequest = () => void run("cancel", () => actions.cancel(conversation.thread));
  const status = [
    fresh ? "Faro va a leer el documento sin los mensajes anteriores." : "",
    here ? chatWaitText(response) : "",
    moved,
    cancelled ? CHAT_TEXTS.cancelled : "",
  ]
    .filter(Boolean)
    .join(" ");

  const commentForm =
    draft.comment !== undefined ? (
      <CommentForm
        id={commentBoxId}
        label={draft.observation ? `Tu respuesta a «${draft.observation.reason}»` : "¿Qué cambiarías?"}
        value={draft.comment}
        onChange={(text) => change((current) => ({ ...current, comment: text }))}
        save={draft.observation ? "Guardar respuesta" : "Guardar comentario"}
        saving={pending === "comment"}
        onSave={(text) => void comment(text)}
        onCancel={() => closeComment(draft.quote)}
      />
    ) : null;
  return (
    <>
      <HeaderActions>
        <ChatCommandMenu onChoose={runCommand} />
      </HeaderActions>
      {anchor && draft.quote && draft.place && !meaning ? (
        <SelectionComment
          dock={chat}
          range={anchor}
          onDismiss={() => {
            if (draft.comment?.trim() || pending === "comment") return;
            if (commentForm) closeComment(draft.quote);
            else setAnchor(null);
          }}
          onComment={() => openComment(draft)}
        >
          {commentForm && (
            <>
              <blockquote className="line-clamp-2 shrink-0 text-sm text-muted-foreground wrap-anywhere">
                «{draft.quote}»
              </blockquote>
              {failure?.what === "comment" && (
                <p role="alert" className="text-sm text-destructive">
                  {failure.reason}
                </p>
              )}
              {commentForm}
            </>
          )}
        </SelectionComment>
      ) : null}
      {/* pushes the chat to the bottom of a short page, and leaves air under the last line of a long one */}
      <div aria-hidden className="min-h-6 flex-1 [overflow-anchor:none]" />
      <section
        ref={chat}
        data-attentive-chat=""
        aria-label="Chat con Faro"
        className={cn(
          "sticky bottom-0 z-(--layer-page-raised) border-t border-border bg-background pt-2.5",
          "pb-[calc(var(--keyboard-height,0px)+max(0.125rem,env(safe-area-inset-bottom)))]",
          className,
        )}
      >
        <div className="flex items-center gap-2 text-xs text-muted-foreground [&:has(>button)]:min-h-11">
          <p className="flex min-w-0 flex-1 flex-col gap-x-1 md:flex-row">
            <span className={cn("min-w-0 truncate text-foreground", kind === "scripts" && "xl:sr-only")}>{title}</span>
            {kind === "scripts" ? (
              <span className="sr-only">{version}</span>
            ) : (
              <span className="min-w-0 leading-snug md:shrink-0">
                {compact ? version.split(" ")[0] : "· " + version}
              </span>
            )}
          </p>
          <DocumentComments
            comments={comments}
            protections={protections.protections}
            asked={new Set(waiting.flatMap((message) => message.comments ?? []))}
            disabled={!provider || pending !== null}
            actions={{
              onShow: ({ field, quote, place, revision }) => {
                if (!field || !showWords(regionId, field, quote, place)) proposals.onVersion(revision);
              },
              onVersion: proposals.onVersion,
              onAlternatives: (one) => void askAlternatives(one),
              onResolve: resolveComments,
            }}
          />
          <ProtectedTexts kind={kind} protections={protections} content={content} />
          {count > 0 && !minimized ? (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 gap-1 px-1 text-xs max-sm:h-10"
              aria-expanded={draft.unfolded}
              onClick={() => change((current) => ({ ...current, unfolded: !current.unfolded }))}
            >
              <MessageCircle aria-hidden />
              {draft.unfolded ? (
                lastAnswer ? (
                  "Última respuesta"
                ) : (
                  "Plegar"
                )
              ) : (
                <span>
                  <span className="max-[420px]:sr-only">Ver conversación</span> ({count})
                </span>
              )}
            </Button>
          ) : null}
          {count > 0 && !minimized ? (
            <IconButton
              label={threadLabel}
              size="icon-sm"
              icon={<MessageSquarePlus />}
              disabled={!!pending}
              onClick={switchConversation}
            />
          ) : null}
          {onClose ? (
            <IconButton label="Cerrar el chat" size="icon-sm" icon={<X className="size-4" />} onClick={onClose} />
          ) : null}
        </div>

        {lastAnswer || (draft.unfolded && count) ? (
          <div id={`${boxId}-answer`} hidden={minimized} className="mt-1 mb-2.5 flow-root">
            {draft.unfolded ? (
              <ol
                ref={scroller}
                aria-label="Conversación con Faro"
                tabIndex={0}
                className="mt-1 flex max-h-[calc(var(--visible-height,100svh)*0.4)] flex-col gap-4 overflow-y-auto overscroll-contain"
              >
                {messages?.map((message) => (
                  <li key={message.id}>
                    <Message message={message} informal={isInformal(message)} proposals={proposals} />
                  </li>
                ))}
              </ol>
            ) : lastAnswer ? (
              <div aria-label="Última respuesta de Faro" role="group">
                <Message
                  message={lastAnswer}
                  informal={isInformal(lastAnswer)}
                  proposals={proposals}
                  short
                  currentProvider={provider}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {loadError ? (
          <div role="alert" className="mb-1.5 flex flex-wrap items-center gap-x-2 text-[13.5px]">
            <p className="[overflow-wrap:anywhere]">
              {messages === undefined
                ? "No se pudo traer la conversación"
                : "La conversación puede estar desactualizada"}
              {failure?.reason.endsWith(`: ${reasonForPerson(loadError)}`) ? "." : `: ${reasonForPerson(loadError)}`}
            </p>
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() => {
                focusBox();
                actions.refresh();
              }}
            >
              <RotateCcw aria-hidden />
              Actualizar conversación
            </Button>
          </div>
        ) : null}
        {failure && !(anchor && failure.what === "comment") ? (
          <p role="alert" className="mb-1.5 text-[13.5px] leading-snug [overflow-wrap:anywhere]">
            {failure.reason}
          </p>
        ) : null}
        {/* The message may address the whole document while the comment still belongs to one phrase. */}
        {!anchor && !fragment && draft.quote && draft.place && draft.comment !== undefined ? (
          <blockquote className="mb-1 line-clamp-2 text-sm text-muted-foreground wrap-anywhere">
            «{draft.quote}»
          </blockquote>
        ) : null}
        {fragment && draft.place && meaning ? (
          <MeaningForm
            saving={pending === "protect"}
            onSave={(condition) => void protect("meaning", condition)}
            onCancel={() => setMeaning(false)}
          />
        ) : draft.quote && draft.place && draft.comment !== undefined ? (
          !anchor && commentForm
        ) : fragment && draft.place && !draft.instructions ? (
          <SelectionActions
            kind={kind}
            disabled={!provider || pending !== null}
            onAsk={({ text, mode }) => void send(text, mode)}
            onWrite={focusBox}
            onQuestion={() => {
              changeMode("talk");
              focusBox();
            }}
            onProtect={(mode) => (mode === "words" ? void protect(mode) : setMeaning(true))}
          />
        ) : null}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-1">
          <div className="min-w-0 flex-1">
            {draft.instructions ? (
              <InstructionList
                kind={kind}
                content={content}
                selected={selection}
                instructions={draft.instructions}
                sending={pending === "send"}
                blocked={!provider || !!response?.pendingProvider || pending !== null}
                onChange={(instructions) => change((current) => ({ ...current, instructions }))}
                onSend={() => void sendInstructions()}
                onJoin={joinInstructions}
              />
            ) : (
              <div className="relative">
                {command ? (
                  <ChatCommandList id={commandsId} commands={commands} active={command} onChoose={runCommand} />
                ) : null}
                <DictatedBox
                  value={draft.text}
                  onChange={(text) => {
                    setClosedAt("");
                    setActiveCommand(0);
                    change((current) => ({ ...current, text }));
                  }}
                  onBoxKeyDown={onCommandKey}
                  boxAria={{
                    "aria-autocomplete": "list",
                    "aria-description": provider ? `Enviar a ${ASSISTANT_PROVIDERS[provider]}` : CHAT_TEXTS.unknown,
                    ...(command
                      ? { "aria-controls": commandsId, "aria-activedescendant": commandOptionId(commandsId, command) }
                      : {}),
                  }}
                  sending={pending === "send"}
                  blocked={!provider || !!response?.pendingProvider || pending !== null}
                  onSend={() => void send(draft.text)}
                  texts={compact ? { ...MESSAGE_TEXTS, placeholder: "Tu mensaje…" } : MESSAGE_TEXTS}
                  sendReplacement={
                    stopInBox ? (
                      <IconButton
                        type="button"
                        label={stopLabel}
                        disabled={pending !== null}
                        onClick={cancelRequest}
                        icon={<Square className="size-3 fill-current" />}
                      />
                    ) : null
                  }
                  leading={
                    <span
                      aria-hidden
                      className="h-10 w-24 shrink-0"
                      {...{ [SEAT_ATTRIBUTE]: command ? undefined : "" }}
                    />
                  }
                  controlKey={controlKey}
                  boxId={boxId}
                  autoFocus={autoFocus && !IS_PHONE}
                  offer={
                    <SplitOffer
                      text={draft.text}
                      onSplit={(instructions) => change((current) => ({ ...current, text: "", instructions }))}
                    />
                  }
                  boxClassName="max-h-[calc(var(--visible-height,100svh)*0.25)]"
                />
              </div>
            )}
          </div>
          {lastAnswer ? (
            <IconButton
              label={
                minimized
                  ? "Mostrar la última respuesta"
                  : draft.unfolded
                    ? "Minimizar la conversación"
                    : "Minimizar la última respuesta"
              }
              icon={minimized ? <ChevronUp /> : <ChevronDown />}
              className="size-10 shrink-0"
              aria-expanded={!minimized}
              aria-controls={`${boxId}-answer`}
              onClick={() =>
                change((current) => ({
                  ...current,
                  unfolded: false,
                  minimizedAnswer: minimized ? undefined : lastAnswer.id,
                }))
              }
            />
          ) : fresh ? (
            <IconButton
              label={threadLabel}
              className="size-10 shrink-0"
              icon={<Undo2 />}
              disabled={!!pending}
              onClick={switchConversation}
            />
          ) : (
            <span aria-hidden className="size-10 shrink-0" />
          )}
          <div className="@container col-start-1">
            <div className="flex flex-col-reverse items-end gap-x-3 @min-[28rem]:flex-row @min-[28rem]:items-center">
              <div
                role="status"
                className="flex min-h-7 w-full min-w-0 flex-1 flex-col justify-center text-xs leading-3.5 text-muted-foreground"
              >
                {status || waiting.length ? (
                  <div className="flex items-center gap-2">
                    <p>{status}</p>
                    {provider && (elsewhere || cancelled) ? (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-7 shrink-0 px-0"
                        disabled={pending !== null}
                        onClick={() => void run("again", () => actions.askAgain(provider, conversation.thread))}
                      >
                        <RotateCcw aria-hidden />
                        {pending === "again"
                          ? "Pidiendo…"
                          : cancelled
                            ? "Reintentar"
                            : `Pedírselo a ${ASSISTANT_PROVIDERS[provider]}`}
                      </Button>
                    ) : null}

                    {waiting.length && !stopInBox ? (
                      <IconButton
                        size="icon-sm"
                        className="ml-auto size-7 shrink-0"
                        label={stopLabel}
                        disabled={pending !== null}
                        onClick={cancelRequest}
                        icon={<Square className="size-3 fill-current" />}
                      />
                    ) : null}
                  </div>
                ) : null}
                {limit ? (
                  <ProtectedTimeNotice protections={protections.protections} content={content} limit={limit} />
                ) : null}
                {!provider ? <p className="mb-1.5">{CHAT_TEXTS.unknown}</p> : null}
                {messages === undefined && !loadError ? <p className="mb-1.5">Trayendo la conversación…</p> : null}
              </div>
              <ChatModeLine
                preferences={<DocumentPreferencesPanel target={target} seen={allMessages?.length ?? 0} />}
                kind={kind}
                mode={draft.mode}
                quick={quick}
                onModeChange={chooseMode}
                selected={fragment ? draft : null}
                keepSelection={!!draft.comment?.trim()}
                onDropSelection={() =>
                  change((current) => ({ ...current, quote: "", place: undefined, observation: undefined }))
                }
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
