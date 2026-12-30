/**
 * What can be asked by its name, typed after a «/» or chosen from the navigation menu. A command writes the request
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

/** The mode menu sends these requests directly only when the message box is empty. */
export const QUICK_REQUESTS = {
  critique:
    "Leelo como alguien del público que recién llega. Citá el punto donde perderías interés o confianza y explicá por qué. Señalá qué conservarías y proponé un cambio puntual solo si mejora la pieza.",
  review:
    "Pedí una lectura independiente del texto completo sin mostrar esta conversación. Que diga qué entendió, qué esperaba y qué recibió. Después contrastá el dictamen con la intención y proponé una corrección solo si hay un problema concreto.",
};

export const REVIEW_COMMAND: ChatCommand = {
  name: "revisar",
  hint: "Una lectura independiente",
  request: { text: QUICK_REQUESTS.review, mode: "review" },
  shortcut: "review",
};

const asks = (name: string, hint: string, mode: ChatMode, text: string): ChatCommand => ({
  name,
  hint,
  request: { text, mode },
});

export const CHAT_COMMANDS: readonly ChatCommand[] = [
  asks(
    "mejorar",
    "Resolver el punto más débil",
    "edit",
    "Buscá el punto que más dificulta entender o disfrutar la idea. Proponé el cambio mínimo que lo resuelva y explicá qué gana el público. Conservá mi voz, la intención y los hechos. Si ya funciona, decime por qué.",
  ),
  asks(
    "acortar",
    "Más corto, con la misma idea",
    "edit",
    "Sacá repeticiones y rodeos. Conservá la idea, el ejemplo que la sostiene y los matices que evitan exagerarla. Comprobá que se pueda decir de corrido y mostrame cuántas palabras ahorramos.",
  ),
  asks(
    "simplificar",
    "Con palabras más simples",
    "edit",
    "Identificá qué expresión necesita explicación. Reescribila con palabras cotidianas para alguien nuevo en el tema. Usá un ejemplo del texto si ayuda y comprobá que siga diciendo lo mismo.",
  ),
  asks(
    "gancho",
    "Tres aperturas para elegir",
    "explore",
    "Escribí tres aperturas para el mismo público desde una escena, una pregunta y una sorpresa del propio texto. En cada una, indicá qué espera ver quien la escucha y dónde lo recibe. No adelantes resultados sin respaldo.",
  ),
  asks(
    "alternativas",
    "Tres opciones para comparar",
    "explore",
    "Dame tres alternativas que cambien el enfoque, no solo las palabras. Conservá el público, los hechos y la intención. Mostrá qué gana y qué pierde cada opción y recomendá una según el efecto buscado.",
  ),
  asks("criticar", "Qué falla y por qué", "critique", QUICK_REQUESTS.critique),
  asks(
    "promesa",
    "Si cumple lo que anuncia",
    "critique",
    "Citá la apertura y explicá qué espera el público. Señalá el pasaje que cumple esa expectativa o qué falta. Si promete de más, ajustá la promesa a lo que se demuestra sin inventar resultados ni forzar una venta.",
  ),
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
