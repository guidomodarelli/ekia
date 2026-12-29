/**
 * The conversation with Faro about one document, the same for an idea and for a script. Each message of the person is
 * for the assistant that was chosen when it was sent: another one never gets it unless the person asks again.
 */
import { providerOf, type AssistantProvider } from "./assistant-provider.ts";

export interface ChatMessage {
  id: string;
  /** `claude` is Faro, whichever assistant it uses. */
  author: "person" | "claude";
  text: string;
  /** The words of the document the person had selected. */
  quote?: string;
  /** When it was written, ISO UTC. */
  at: string;
  /** Who it was sent to, or who answered. */
  provider?: AssistantProvider;
  /** The person took it back before it was answered. It stays in the conversation and can be asked again. */
  cancelled?: true;
  /** In an answer, the last message Faro had read. What came after it still waits. */
  answers?: string;
}

/** What the page sends. Its id makes a retry after a lost answer the same message. */
export interface ChatMessageDraft {
  id: string;
  text: string;
  quote?: string;
  provider: AssistantProvider;
}

/** How much of a selection goes with a message. */
export const MAX_QUOTE_LENGTH = 600;

/** Messages the last answer did not see, oldest first, also the cancelled ones. */
function sinceLastAnswer(messages: readonly ChatMessage[]): ChatMessage[] {
  const reply = messages.map(({ author }) => author).lastIndexOf("claude");
  const read = messages.findIndex(({ id }) => id === messages[reply]?.answers);
  return messages.slice((read < 0 ? reply : read) + 1).filter(({ author }) => author === "person");
}

/** What Faro still has to answer. */
export const waitingMessages = (messages: readonly ChatMessage[]) =>
  sinceLastAnswer(messages).filter(({ cancelled }) => !cancelled);

/** What the person took back and can ask again: only while nothing came after it. */
export const cancelledMessages = (messages: readonly ChatMessage[]) =>
  waitingMessages(messages).length ? [] : sinceLastAnswer(messages);

/** Who has to answer: the assistant of the newest message that waits, or null when none does. */
export function awaitedProvider(
  messages: readonly ChatMessage[],
  current: AssistantProvider = providerOf(),
): AssistantProvider | null {
  const last = waitingMessages(messages).at(-1);
  return last ? (last.provider ?? current) : null;
}
