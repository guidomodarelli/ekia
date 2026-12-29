/**
 * A long remark about a document, told apart into the instructions it brings («dejá el gancho, acortá la línea 2 y no
 * toques el final»). The rules are fixed and no model is asked, so it can follow what the person writes.
 *
 * Browsers dictate without punctuation, so what starts an instruction is its verb. When it is not clear where one ends,
 * the text stays together: the person can edit it, and nothing is said that they did not say.
 */
import { MAX_QUOTE_LENGTH } from "./document-chat.ts";
import { textFields, textName } from "./document-selection.ts";
import { partName, partOf, timesThere } from "./protections.ts";
import type { DocumentKind, RevisionContent } from "./revisions.ts";

/** Words of a field that stay exactly as they are. */
export interface WordsLock {
  field: string;
  quote: string;
}

/** What an instruction is about. */
export interface ReadInstruction {
  /** It asks for something to stay as it is. */
  keep: boolean;
  /** The parts it names, as the person reads them, or "" when it is about the whole document. */
  name: string;
  fields: string[];
  /** A line it names that the document does not have. */
  missing: string;
  /** What Reloop can protect by itself. Empty when only whoever reads the instruction can tell what has to stay. */
  locks: WordsLock[];
}

const VERBS =
  "abrí acercá aclará acortá actualizá achicá adaptá agrandá agregá ajustá alargá aligerá anotá aprovechá arrancá " +
  "arreglá armá bajá borrá buscá cambiá cerrá combiná comenzá compará completá contá convertí corregí cortá dejá decí " +
  "destacá detallá dividí eliminá empezá enfatizá escribí evitá explicá generá hacé incluí intercambiá juntá limpiá " +
  "mantené conservá respetá protegé cuidá marcá mejorá mencioná mostrá mové nombrá ordená partí pasá poné preguntá " +
  "presentá probá proponé quitá recortá reducí reemplazá reescribí reforzá repetí replanteá resaltá resolvé resumí " +
  "revisá sacá separá simplificá suavizá subí sumá terminá traducí traé uní usá volvé";
/** The same for whoever does not use «vos». They are also other words, so they only count at the start of a sentence. */
const PLAIN_VERBS =
  "abre aclara acorta agrega ajusta alarga añade baja borra cambia cierra conserva corrige corta deja di elimina empieza " +
  "escribe evita explica haz incluye junta mantén mejora mueve muestra pon quita reduce reemplaza reescribe repite resalta " +
  "respeta resume revisa saca separa simplifica sube suma termina une usa";
const NOT_TO =
  "acortes agregues alargues borres cambies cortes digas edites elimines expliques hagas menciones modifiques muestres " +
  "muevas nombres pierdas pongas quites reescribas repitas saques sumes toques uses";

const plain = (text: string) => text.toLowerCase().normalize("NFD").replaceAll(/\p{M}/gu, "");
const VOSEO: ReadonlySet<string> = new Set(VERBS.split(" "));
const SENTENCE_VERBS: ReadonlySet<string> = new Set(PLAIN_VERBS.split(" "));
const FORBIDDEN: ReadonlySet<string> = new Set(NOT_TO.split(" "));
/** After one of these, the verb belongs to the phrase it is in. */
const HOLDS_ON: ReadonlySet<string> = new Set(
  (
    "que qué si cuando cuándo donde dónde como cómo quien quién para porque aunque mientras o u ni no con sin de un una el " +
    "la los las lo me te se diga digan dice decir diciendo tipo"
  ).split(" "),
);

// prettier-ignore
const NUMBERS: Readonly<Record<string, number>> = {
  uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  primera: 1, segunda: 2, tercera: 3, cuarta: 4, quinta: 5, sexta: 6,
};
const NUMBER = "\\d+|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez";
const ORDINAL = "primera|segunda|tercera|cuarta|quinta|sexta|ultima";
const LINE = `lineas? (?:${NUMBER})(?: y (?:${NUMBER}))?|(?:${ORDINAL}) linea`;
const NAMED = `ganchos?(?: (?:${NUMBER}))?|aperturas?|cierres?|remate|pregunta final|desarrollo|cuerpo|titulo`;
/** Words that name a part only when they are not the end or the start of something else. */
const EDGE = "inicio|principio|comienzo|arranque|final";
const PART = `${LINE}|${NAMED}|${EDGE}`;
const WHOLE = "guion|video|reel|texto|idea";

/** Three dots are only a pause. */
const SENTENCE_END = /(?<!\.)[.!?;](?=\s|$)|\n/g;
const QUOTED = /«[^»]*»|“[^”]*”|"[^"]*"/g;
/** «Que diga…»: what comes after may be the words to say. */
const SPOKEN =
  /\b(?:que (?:diga|digan|dice|dicen|pregunte)|diciendo|algo como)\b[^.;\n]*$|\b(?:deci|decile|diga|dice|pregunta|frase|texto):[^.;\n]*$/;
/** Where the verb of an instruction is after the place or the condition it starts with. */
const BEFORE_THE_VERB = new RegExp(
  `(?:^|[,;.\\n]|\\s(?:y|e|pero)(?=\\s))\\s*(?:(?:y |e |pero )?(?:en|al|a|para) (?:el |la |los |las )?(?:${PART})` +
    `|(?:y |e )?(?:despues|luego)|(?:si|cuando|donde) [^,.;\\n]*,)[\\s,]*$`,
);
/** Without a pause, the place can be of what was said before it or of what comes after. */
const PLACE_OF_ANY = new RegExp(`\\b(?:en|al) (?:el |la )?(?:${PART})\\s*$`);
const ABOUT_A_PART = new RegExp(`^(?:y |e |pero )?(?:en |al |a )?(?:el |la |los |las )?(?:${PART})\\b`);
const TOPIC_KEEP = new RegExp(
  `(?<=^|[\\s,.;])(?:(?:el|la|los|las) (?:${PART})|est[oae]) (?:no (?:lo|la|los|las) (?:toques|cambies|modifiques)|deja(?:lo|la|los|las))\\b`,
  "g",
);
const ASKS_WITHOUT_VERB = /^(?:y |pero )?(?:quiero|quisiera|necesito|prefiero|me gustaria|hay que|habria que|que no)\b/;

/** The same length as `text`, so a place in one is a place in the other. */
const sameLength = (text: string) =>
  Array.from(text, (character) => (character.length > 1 ? character : (plain(character)[0] ?? character))).join("");

const trimmed = (text: string) =>
  text
    .replace(/^[\s,;]+/, "")
    .trim()
    .replace(/^(?:(?:y|e|pero|además|también)(?=[\s,])[\s,]*)+/i, "")
    .replace(/(?:[\s,;]|(?<=[\s,])(?:y|e|pero|además|también)$)+$/i, "")
    .trim();
const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** Where each verb that asks for something is. `sentence` when it only counts at the start of one. */
function verbsOf(text: string): { at: number; sentence: boolean }[] {
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((match) => ({
    word: match[0].toLowerCase(),
    at: match.index,
  }));
  const quoted = [...text.matchAll(QUOTED)].map((match) => [match.index, match.index + match[0].length] as const);
  const folded = sameLength(text);
  const topics = [...folded.matchAll(TOPIC_KEEP)].map((match) => [match.index, match.index + match[0].length] as const);
  const verbs = words.flatMap(({ word, at }, index) => {
    if (quoted.some(([from, to]) => at > from && at < to) || SPOKEN.test(folded.slice(0, at))) return [];
    if (topics.some(([from, to]) => at > from && at < to)) return [];
    if (topics.some(([from]) => at === from)) return [{ at, sentence: false }];
    const previous = words[index - 1];
    // a word before a comma or a period is in another phrase
    const joined = previous && !/[,.;!?\n]/.test(text.slice(previous.at, at)) ? previous.word : "";
    if (FORBIDDEN.has(word) && joined === "no") {
      const before = words[index - 2];
      const holds = before && !/[,.;!?\n]/.test(text.slice(before.at, previous!.at)) && HOLDS_ON.has(before.word);
      return holds ? [] : [{ at: previous!.at, sentence: false }];
    }
    if (HOLDS_ON.has(joined)) return [];
    if (VOSEO.has(word)) return [{ at, sentence: false }];
    return SENTENCE_VERBS.has(word) ? [{ at, sentence: true }] : [];
  });
  return verbs;
}

/** Where each instruction starts. */
function startsOf(text: string): number[] {
  const folded = sameLength(text);
  const verbs = verbsOf(text);
  const sentences = [0, ...[...text.matchAll(SENTENCE_END)].map((match) => match.index + match[0].length)];
  return sentences.flatMap((from, index) => {
    const sentence = folded.slice(from, sentences[index + 1]);
    const first = from + sentence.length - sentence.trimStart().length;
    const own = verbs.filter(
      ({ at, sentence: onlyFirst }) => at >= from && at < from + sentence.length && (!onlyFirst || at === first),
    );
    if (!own.length)
      return ABOUT_A_PART.test(sentence.trimStart()) || ASKS_WITHOUT_VERB.test(sentence.trimStart()) ? [from] : [];
    // what comes before the first verb is part of what it asks
    const starts = [from];
    for (const [position, { at }] of own.entries()) {
      if (!position) continue;
      const before = folded.slice(from, at);
      const lead = BEFORE_THE_VERB.exec(before);
      const start = lead ? from + lead.index : at;
      if (!lead && PLACE_OF_ANY.test(before)) continue;
      // «acortá, mejorá y simplificá el cierre»: the first ones have nothing of their own
      if (wordsIn(trimmed(text.slice(own[position - 1]!.at, start))).length < 2) continue;
      starts.push(start);
    }
    return starts;
  });
}

/**
 * The instructions of a text, in the words it was said.
 *
 * @returns one text for each, or a single one when it cannot be told apart.
 */
export function splitInstructions(text: string): string[] {
  const [, ...starts] = startsOf(text);
  return [0, ...starts].map((start, index) => trimmed(text.slice(start, starts[index]))).filter(Boolean);
}

/** The parts a text names, in the order of the document. «El final del gancho» is about the opening. */
function partsOf(kind: DocumentKind, content: RevisionContent, text: string) {
  const all = textFields(kind, content).map(({ id }) => id);
  const fields = new Set<string>();
  let missing = "";
  const words = plain(text)
    // «acortá el guion sin tocar el gancho» is not about the opening
    .replaceAll(/\bsin \p{L}+r(?:lo|la|los|las)? [^,.;]*/gu, " ")
    .replaceAll(new RegExp(`\\b(?:${EDGE}) (?:de |del )(?:el |la |los |las )?(?!(?:${WHOLE})\\b)`, "g"), " ");
  const addLine = (number: number) => {
    const id = `body-${number}`;
    if (all.includes(id)) fields.add(id);
    else missing = textName(kind, id);
  };
  const lines = all.filter((id) => partOf(id) === "body").length;
  for (const [found] of words.matchAll(new RegExp(`\\b(?:${PART})\\b`, "g"))) {
    const numbers = (found.match(/\p{L}+|\d+/gu) ?? []).flatMap((word) => Number(word) || NUMBERS[word] || []);
    if (/linea/.test(found)) {
      if (kind === "scripts") for (const number of found.startsWith("ultima") ? [lines] : numbers) addLine(number);
      continue;
    }
    const part = /^(?:gancho|apertura|inicio|principio|comienzo|arranque)/.test(found)
      ? "hook"
      : /^(?:cierre|remate|pregunta|final)/.test(found)
        ? "closing"
        : found === "titulo"
          ? "title"
          : "body";
    const own = all.filter((id) => partOf(id) === part);
    const every = part === "body" || /^(?:ganchos|aperturas|cierres)/.test(found);
    for (const id of every ? own : own.slice((numbers[0] ?? 1) - 1, numbers[0] ?? 1)) fields.add(id);
  }
  return { fields: all.filter((id) => fields.has(id)), missing };
}

/** «Gancho y Línea 2». Every line together is the body. */
function nameOf(kind: DocumentKind, content: RevisionContent, fields: readonly string[]): string {
  const lines = textFields(kind, content).filter(({ id }) => partOf(id) === "body").length;
  const whole = lines > 1 && fields.filter((id) => partOf(id) === "body").length === lines;
  const names = fields.map((id) => (whole && partOf(id) === "body" ? partName(kind, "body") : textName(kind, id)));
  const each = [...new Set(names)];
  return each.length > 1 ? `${each.slice(0, -1).join(", ")} y ${each.at(-1)}` : (each[0] ?? "");
}

const KEEP =
  "no (?:me |le |se )?(?:toques|cambies|modifiques|muevas|reescribas|edites)|que no (?:se (?:toque|cambie)|cambies?|toques)";
const KEEP_AS_IS = `${KEEP}|mante(?:ne|n)|conserva|respeta|protege`;
const SELECTED = "esto|eso|este fragmento|esta frase|esta parte|lo elegido";
const THING = `(?:(?:el|la|los|las|al|a la|del|de la) )?(?:${PART})|${SELECTED}`;
const THINGS = `(?:nada )?(?:${THING})(?:(?:,? (?:y|ni)|,) (?:${THING}))*`;
const AS_IT_IS = "asi|igual|intact[oa]s?|tal cual|(?:asi )?como esta[ns]?|palabra por palabra|quiet[oa]s?|fij[oa]s?";
/** The whole instruction is that those parts stay: nothing else was said that Reloop could miss. */
const ONLY_KEEPS = new RegExp(
  `^(?:(?:${KEEP_AS_IS}|deja|cuida) ${THINGS}(?: (?:${AS_IT_IS}))*` +
    `|(?:${THINGS}) (?:no (?:lo|la|los|las) (?:toques|cambies|modifiques)|(?:deja(?:lo|la|los|las)|queda[n]?)(?: (?:${AS_IT_IS}))+))$`,
);
const KEEPS = new RegExp(
  `^(?:(?:${KEEP_AS_IS})\\b|deja(?:lo|la|los|las)? .*(?:${AS_IT_IS})$|.*\\bno (?:lo|la|los|las) (?:toques|cambies|modifiques)\\b)`,
);

/** The words of a stored text as they are read, without its marks. */
const shownWords = (stored: string) =>
  stored
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .trim();

/**
 * What an instruction is about.
 *
 * @param selected the words the person has selected, for an instruction about «esto».
 */
export function readInstruction(
  kind: DocumentKind,
  content: RevisionContent,
  text: string,
  selected?: WordsLock,
): ReadInstruction {
  const { fields, missing } = partsOf(kind, content, text);
  const said = plain(text)
    .replaceAll(/,? ?\bpor favor\b/g, "")
    .replaceAll(/[.!¡\s]+$|^[\s¡]+/g, "")
    .replaceAll(/\s+/g, " ");
  const only = !missing && ONLY_KEEPS.test(said);
  const about = { keep: only || KEEPS.test(said), name: nameOf(kind, content, fields), fields, missing };
  if (!only) return { ...about, locks: [] };
  const texts = textFields(kind, content);
  const locks: WordsLock[] = fields
    .map((field) => ({ field, quote: shownWords(texts.find(({ id }) => id === field)!.text) }))
    .filter(({ quote }) => quote);
  if (selected && new RegExp(`\\b(?:${SELECTED})\\b`).test(said)) locks.push(selected);
  // Reloop looks for the words the same way
  const kept = ({ field, quote }: WordsLock) =>
    quote.length <= MAX_QUOTE_LENGTH && timesThere(kind, content, { part: partOf(field), quote }) > 0;
  return { ...about, locks: locks.every(kept) ? locks : [] };
}

/** The parts that some instructions change and others keep, as the person reads them. */
export function clashingParts(instructions: readonly ReadInstruction[]): string[] {
  const kept = new Set(instructions.filter(({ keep }) => keep).flatMap(({ fields }) => fields));
  const clashing = instructions.filter(({ keep, fields }) => !keep && fields.some((field) => kept.has(field)));
  return [...new Set(clashing.map(({ name }) => name))];
}

/** The message with the instructions the person chose. */
export const instructionsMessage = (texts: readonly string[]): string =>
  texts.length === 1
    ? texts[0]!.trim()
    : `Hacé estas indicaciones:\n${texts.map((text, index) => `${index + 1}. ${text.trim()}`).join("\n")}`;
