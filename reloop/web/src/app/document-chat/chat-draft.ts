/**
 * What the person left half done in the conversation about each document, for as long as the tab lives: the text, the
 * words they had selected, whether the conversation was unfolded and where they were reading. Each document has its own.
 */
import type { ChatMessage } from "../../comun/document-chat.ts";
import type { ChatMode } from "../../comun/chat-modes.ts";
import { instructionsMessage } from "../../comun/spoken-instructions.ts";
import { chosenOf, type DraftInstruction } from "./instruction-list.tsx";
import type { Selected } from "./selection-place.ts";

export interface ChatDocument {
  kind: "ideas" | "scripts";
  id: string;
}

/** Las respuestas tardías de Faro no cambian la conversación elegida por la persona. */
export function activeThread(draft: ChatDraft, messages: readonly ChatMessage[] | undefined) {
  const thread = draft.newThread ?? messages?.filter((message) => message.author === "person").at(-1)?.thread;
  return thread ? { thread } : {};
}

export interface ChatDraft {
  /** Hasta el primer envío se puede volver al intercambio anterior. */
  newThread?: string | undefined;
  text: string;
  /** What they want back from the next message. Without it Faro works it out. */
  mode?: ChatMode | undefined;
  quote: string;
  /** Where those words are, when they can be edited. */
  place?: Selected["place"];
  /** What they were writing about those words, while its box is open. */
  comment?: string | undefined;
  /** What a reading found, while that comment is the answer to it. */
  observation?: { id: string; reason: string } | undefined;
  /** What they were writing, told apart to choose what to send. It takes the place of the box. */
  instructions?: DraftInstruction[] | undefined;
  /** The conversation was unfolded. */
  unfolded: boolean;
  /** Hiding one answer must not hide the next one. */
  minimizedAnswer?: string | undefined;
  /** The last send, to repeat it as the same message when its answer was lost. */
  attempt?: { id: string; text: string; quote: string; mode?: ChatMode | undefined } | undefined;
}

const EMPTY_DRAFT: ChatDraft = { text: "", quote: "", unfolded: false };
const keyOf = ({ kind, id }: ChatDocument, what: string) => `document-chat:${kind}:${id}:${what}`;
const ACTIVE_IDEA = "document-chat:active-idea";

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch (storageError) {
    console.warn(`chat-draft:read no pudo leer ${key}`, storageError);
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch (storageError) {
    console.warn(`chat-draft:write no pudo guardar ${key}`, storageError);
  }
}

export function readDraft(document: ChatDocument): ChatDraft {
  const saved = read(keyOf(document, "draft"));
  if (!saved) return EMPTY_DRAFT;
  try {
    return { ...EMPTY_DRAFT, ...(JSON.parse(saved) as Partial<ChatDraft>) };
  } catch (parseError) {
    console.warn(`chat-draft:readDraft el borrador de ${document.kind}/${document.id} no es JSON`, parseError);
    return EMPTY_DRAFT;
  }
}

export const saveDraft = (document: ChatDocument, draft: ChatDraft): void =>
  write(keyOf(document, "draft"), JSON.stringify(draft));

/** The draft once Reloop has its last send: what was written after it stays. */
export function withoutSent(draft: ChatDraft): ChatDraft {
  const { attempt, instructions } = draft;
  if (!attempt) return draft;
  const listed = instructions && instructionsMessage(chosenOf(instructions).map(({ text }) => text)) === attempt.text;
  return {
    ...draft,
    attempt: undefined,
    // the mode was for that message: the next one starts without a choice, as the person sees it
    ...(draft.text === attempt.text ? { text: "", ...(draft.mode === attempt.mode ? { mode: undefined } : {}) } : {}),
    ...(listed ? { instructions: undefined } : {}),
    ...(!draft.comment?.trim() && draft.quote === attempt.quote ? { quote: "", place: undefined } : {}),
  };
}

export const readPosition = (document: ChatDocument): number => Number(read(keyOf(document, "position"))) || 0;
export const savePosition = (document: ChatDocument, top: number): void =>
  write(keyOf(document, "position"), String(Math.round(top)));

/** The idea whose conversation is open. */
export const readActiveIdea = (): string | null => read(ACTIVE_IDEA);
export const saveActiveIdea = (id: string | null): void => write(ACTIVE_IDEA, id);
