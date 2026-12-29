/**
 * The conversation with Faro about one document, the same for an idea and for a script. Each message of the person is
 * for the assistant that was chosen when it was sent: another one gets it only once it was answered, as what was already
 * talked about, or when the person asks again.
 */
import type { AssistantProvider } from "./assistant-provider.ts";
import type { ChatMode } from "./chat-modes.ts";
import type { SelectedPlace } from "./document-selection.ts";

export interface ChatMessage {
  id: string;
  /** Omitted for the initial conversation of this document. */
  thread?: string;
  /** `claude` is Faro, whichever assistant it uses. */
  author: "person" | "claude";
  text: string;
  /** What the person wants back. Without it Faro works it out. */
  mode?: ChatMode;
  /** The words of the document the person had selected. */
  quote?: string;
  /** Where those words were, when they can be edited. Without it they are only what the message talks about. */
  place?: ChatPlace;
  /** In an answer, the proposal it brings (`revisions.ts`). It changes nothing until the person accepts it. */
  proposal?: string;
  /** In an answer, it only asks the person what they meant. */
  clarify?: true;
  /** The proposal the person wants another take on. The new one joins its set. */
  variantOf?: string;
  /** The confirmed version whose development the person wants to explore. */
  exploreFrom?: number;
  /** The comments the person wants resolved. The answer says what happens with each one. */
  comments?: string[];
  /** When it was written, ISO UTC. */
  at: string;
  /** Who it was sent to, or who answered. */
  provider?: AssistantProvider;
  /** Settings requested for this Codex reply. The actual model is unconfirmed. */
  requestedModel?: string;
  requestedEffort?: string;
  /** The person took it back before it was answered. It stays in the conversation and can be asked again. */
  cancelled?: true;
  /** New each time the person asks again, so an answer to the previous request finds nothing to answer. */
  request?: string;
  /** In an answer, the messages it settles. One without this list settles everything before it. */
  answers?: string[];
}

/** A place with how its field is called («Línea 2»). */
export interface ChatPlace extends SelectedPlace {
  name: string;
}

/** What the page sends. Its id makes a retry after a lost answer the same message. */
export interface ChatMessageDraft {
  id: string;
  /** Omitted for the initial conversation of this document. */
  thread?: string;
  text: string;
  mode?: ChatMode;
  quote?: string;
  place?: SelectedPlace;
  variantOf?: string;
  /** The confirmed version whose development the person wants to explore. */
  exploreFrom?: number;
  comments?: string[];
  provider: AssistantProvider;
}

/** How much of a selection goes with a message. */
export const MAX_QUOTE_LENGTH = 600;

/**
 * Selects one conversation in document order, including cancelled and answered messages.
 *
 * @param messages - The document's complete conversation history.
 * @param thread - The selected conversation, omitted for the initial one.
 * @returns Messages from that conversation only.
 */
export function threadMessages(messages: readonly ChatMessage[], thread?: string): ChatMessage[] {
  return messages.filter((message) => message.thread === thread);
}

/** Messages no answer settled, oldest first, also the cancelled ones. */
export function unanswered(messages: readonly ChatMessage[]): ChatMessage[] {
  const settled = new Set(messages.flatMap(({ answers }) => answers ?? []));
  const settledBefore = new Map<string | undefined, number>();
  messages.forEach(({ author, answers, thread }, index) => {
    if (author === "claude" && !answers) settledBefore.set(thread, index);
  });
  return messages.filter(
    ({ id, author, thread }, index) =>
      author === "person" && index > (settledBefore.get(thread) ?? -1) && !settled.has(id),
  );
}

/** What Faro still has to answer, whichever assistant it was sent to. */
export const waitingMessages = (messages: readonly ChatMessage[]) =>
  unanswered(messages).filter(({ cancelled }) => !cancelled);

/** What waits for one assistant. A message stays with the one it was sent to, also when a newer one goes to another. */
export const waitingFor = (messages: readonly ChatMessage[], provider: AssistantProvider) =>
  waitingMessages(messages).filter((message) => (message.provider ?? provider) === provider);

/** What the person took back and can ask again: only while nothing came after it. */
export const cancelledMessages = (messages: readonly ChatMessage[]) =>
  waitingMessages(messages).length ? [] : unanswered(messages);

/** What an answer names to say up to where it read. */
export const requestOf = ({ id, request }: ChatMessage) => request ?? id;
