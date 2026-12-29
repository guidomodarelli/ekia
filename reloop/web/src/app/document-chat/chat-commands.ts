/**
 * What can be asked by its name, typed after a «/» or chosen from the menu next to the mode. A command writes the request
 * and its mode: the person reads what it is about and sends it.
 */
import type { ChatMode } from "../../comun/chat-modes.ts";
import type { Shortcut } from "../shortcuts/shortcut-keys.ts";
import type { ChatDraft } from "./chat-draft.ts";

export interface ChatCommand {
  name: string;
  /** What it does, next to its name. */
  hint: string;
  /** Without a request it opens the versions. */
  request?: { text: string; mode: ChatMode };
  /** The keys that do the same. */
  shortcut?: Shortcut;
}

export const REVIEW_COMMAND: ChatCommand = {
  name: "revisar",
  hint: "Una lectura independiente",
  request: { text: "Necesito otra lectura antes de seguir.", mode: "review" },
  shortcut: "review",
};

const asks = (name: string, hint: string, mode: ChatMode, text: string): ChatCommand => ({
  name,
  hint,
  request: { text, mode },
});

export const CHAT_COMMANDS: readonly ChatCommand[] = [
  asks("mejorar", "Una propuesta mejor", "edit", "Mejorá esto."),
  asks("acortar", "Más corto, con la misma idea", "edit", "Acortá esto sin perder la idea."),
  asks("simplificar", "Con palabras más simples", "edit", "Decí esto de forma más simple."),
  asks("gancho", "Tres aperturas para elegir", "explore", "Dame tres ganchos distintos para esto."),
  asks("alternativas", "Tres opciones para comparar", "explore", "Dame tres alternativas para esto."),
  asks("criticar", "Qué falla y por qué", "critique", "Criticá esto: qué funciona, qué no y por qué."),
  asks("promesa", "Si cumple lo que anuncia", "critique", "Fijate si se cumple lo que promete el principio, y dónde."),
  REVIEW_COMMAND,
  { name: "comparar", hint: "Abre las versiones", shortcut: "versions" },
];

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const TYPED = /^\/\S*$/;

/** The commands that start like what is being typed. Anything after the word is already a message. */
export const commandsFor = (text: string): readonly ChatCommand[] =>
  TYPED.test(text) ? CHAT_COMMANDS.filter(({ name }) => name.startsWith(plain(text.slice(1)))) : [];

/** The draft once a command is chosen. What was written stays after the request. */
export function withCommand(draft: ChatDraft, chosen: ChatCommand): ChatDraft {
  const { request } = chosen;
  const written = commandsFor(draft.text).includes(chosen) ? "" : draft.text;
  if (!request) return written === draft.text ? draft : { ...draft, text: written };
  const { text, mode } = request;
  return { ...draft, mode, text: written.startsWith(text) ? written : `${text} ${written}` };
}
