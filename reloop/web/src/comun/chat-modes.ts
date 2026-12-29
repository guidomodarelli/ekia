/**
 * What the person wants back from Faro. Without a mode Faro works it out, and asks when it is not clear. The server
 * refuses what a mode does not bring (`server/storage/proposal-answers.ts`), and `tools/document_chats.py` tells whoever
 * answers what to do in each one.
 */
import type { ChatMessage } from "./document-chat.ts";

/** `brings`: what an answer can leave waiting for the person. An option is one of several, never the change itself. */
export const CHAT_MODES = {
  talk: { label: "Conversar", brings: "nothing" },
  critique: { label: "Criticar", brings: "nothing" },
  review: { label: "Revisar", brings: "nothing" },
  edit: { label: "Editar", brings: "changes" },
  explore: { label: "Explorar", brings: "options" },
} as const;
export type ChatMode = keyof typeof CHAT_MODES;

export const isChatMode = (value: unknown): value is ChatMode =>
  typeof value === "string" && Object.hasOwn(CHAT_MODES, value);

/** Whether an answer to this message can bring that. Whoever can be given a change can be given options too. */
export function canBring({ mode }: ChatMessage, what: "changes" | "options"): boolean {
  const brings = mode ? CHAT_MODES[mode].brings : "changes";
  return brings === "changes" || brings === what;
}
