// @vitest-environment node
/** What a proposal brings to a document that changed meanwhile: what the person wrote stays unless they choose it. */
import { describe, expect, it } from "vitest";
import {
  chosenPicks,
  incomingChanges,
  optionPicks,
  placedPicks,
  waitingPhrase,
  type IncomingChange,
} from "../../web/src/app/history/proposal-picks.ts";
import { comparePieces } from "../../web/src/comun/document-diff.ts";
import {
  applyPicks,
  type DocumentPieces,
  type PieceList,
  type PiecePlace,
} from "../../web/src/comun/document-pieces.ts";

const WORDS = {
  A: "Abrí la planilla vieja.",
  B: "Mirá quién escribió.",
  C: "Guardá otra copia.",
  D: "Avisale a tu socio.",
};
type Letter = keyof typeof WORDS;
const spelled = (letters: string) => [...letters].map((letter) => WORDS[letter as Letter]);
const textOf = (list: PieceList, texts: readonly string[], title = "Uno"): DocumentPieces => ({
  fields: { titulo: title },
  lists: { [list]: texts.map((text) => ({ text, extra: {} })) },
});

function review(list: PieceList, original: string[], proposal: string[], current: string[]) {
  const [before, after, open] = [textOf(list, original), textOf(list, proposal), textOf(list, current, "Otro título")];
  const changes = incomingChanges(comparePieces(before, after), before, after, open);
  const resultOf = (chosen: (change: IncomingChange) => boolean) => {
    const keys = new Set(changes.filter(chosen).map(({ key }) => key));
    const picks = chosenPicks(changes, (key) => keys.has(key), {});
    return picks && applyPicks(open, after, picks).lists[list]!.map(({ text }) => text);
  };
  return { changes, resultOf, byDefault: resultOf(({ safe }) => safe), all: resultOf(() => true) };
}
/** The four phrases with one more, or with one of them written again. */
function replaced(place: number, count: number, text: string): string[] {
  const texts = spelled("ABCD");
  texts.splice(place, count, text);
  return texts;
}
const permutations = (letters: string): string[] =>
  letters.length < 2
    ? [letters]
    : [...letters].flatMap((letter) => permutations(letters.replace(letter, "")).map((rest) => letter + rest));

describe("Sumar una propuesta a un texto que cambió", () => {
  it("no reemplaza una frase parecida que la persona escribió en el mismo lugar", () => {
    const mine = "Compará la hora de cada carpeta mía.";
    const { changes, byDefault, all } = review(
      "lines",
      spelled("AB"),
      [WORDS.A, "Compará la hora de cada archivo.", WORDS.B],
      [WORDS.A, mine, WORDS.B],
    );
    expect(changes).toMatchObject([{ now: mine, safe: false }]);
    expect(byDefault).toEqual([WORDS.A, mine, WORDS.B]);
    // it is said before choosing it
    expect(all).toEqual([WORDS.A, "Compará la hora de cada archivo.", WORDS.B]);
  });

  it("un gancho nuevo deja como alternativa el que estaba elegido, y si la persona lo cambió no entra solo", () => {
    const added = ["¿Y si te falta una hora?", ...spelled("AB")];
    expect(review("openings", spelled("AB"), added, spelled("AB")).byDefault).toEqual(added);
    const mine = ["Abrí la planilla nueva.", WORDS.B];
    const { byDefault, all, changes } = review("openings", spelled("AB"), added, mine);
    expect(byDefault).toEqual(mine);
    expect(changes).toMatchObject([{ now: mine[0], safe: false }]);
    expect(all).toEqual([added[0], ...mine]);
  });

  it("una fusión no saca una frase si lo que la reemplaza no entra", () => {
    const old = "Compará la hora de cada archivo nuevo.";
    const merged = "Abrí la planilla vieja y compará la hora de cada archivo nuevo.";
    const mine = "Compará la hora de cada archivo que abriste.";
    const { byDefault } = review("lines", [WORDS.A, old, WORDS.D], [merged, WORDS.D], [WORDS.A, mine, WORDS.D]);
    expect(byDefault).toEqual([WORDS.A, mine, WORDS.D]);
    // without a change of the person, the whole of it goes in
    expect(review("lines", [WORDS.A, old, WORDS.D], [merged, WORDS.D], [WORDS.A, old, WORDS.D]).byDefault).toEqual([
      merged,
      WORDS.D,
    ]);
  });

  it.each(["lines", "openings", "body"] as const)(
    "todos los cambios de orden dejan el orden propuesto (%s)",
    (list) => {
      for (const order of permutations("ABCD")) {
        const { all, changes } = review(list, spelled("ABCD"), spelled(order), spelled("ABCD"));
        expect({ order, all }).toEqual({ order, all: spelled(order) });
        // one by one, no phrase is lost or repeated
        for (const { key } of changes) {
          const alone = review(list, spelled("ABCD"), spelled(order), spelled("ABCD")).resultOf(
            (one) => one.key === key,
          );
          expect({ order, key, texts: alone && [...alone].sort() }).toEqual({
            order,
            key,
            texts: spelled("ABCD").sort(),
          });
        }
      }
    },
  );

  it.each(["lines", "openings", "body"] as const)(
    "sumar todo deja la propuesta aunque agregue, saque y cambie el orden a la vez (%s)",
    (list) => {
      const news = ["Preguntá quién la usa hoy.", "Fijate la fecha."];
      const waiting: string[] = [];
      for (const order of permutations("ABCD").flatMap((one) => [one, one.slice(0, 3), one.slice(0, 2)]))
        for (let first = 0; first <= order.length; first++)
          for (let second = first; second <= order.length; second++) {
            const proposal = spelled(order);
            proposal.splice(second, 0, news[1]!);
            proposal.splice(first, 0, news[0]!);
            const { all, byDefault } = review(list, spelled("ABCD"), proposal, spelled("ABCD"));
            // an alternative that follows no phrase of the text asks for its place instead of guessing
            if (!all) waiting.push(order);
            expect({ proposal, all: all ?? proposal }).toEqual({ proposal, all: proposal });
            expect(byDefault).not.toBeNull();
          }
      expect(waiting.length > 0).toBe(list === "openings");
    },
  );

  it.each(["lines", "openings", "body"] as const)(
    "lo que viene elegido nunca pierde lo escrito a mano (%s)",
    (list) => {
      const mine = "Esto lo escribí yo recién.";
      for (const order of permutations("ABCD").flatMap((one) => [one, one.slice(0, 3), one.slice(0, 2)]))
        for (let place = 0; place <= 4; place++) {
          const added = replaced(place, 0, mine);
          const rewritten = replaced(Math.min(place, 3), 1, mine);
          for (const current of [added, rewritten]) {
            const { byDefault } = review(list, spelled("ABCD"), spelled(order), current);
            expect({ order, current, kept: byDefault?.filter((text) => text === mine) }).toEqual({
              order,
              current,
              kept: [mine],
            });
          }
        }
    },
  );

  it("no repite lo que la persona ya sumó y dice qué cambió alrededor de las mismas palabras", () => {
    const proposal = spelled("ACB");
    expect(review("lines", spelled("AB"), proposal, proposal).all).toEqual(proposal);
    const [before, after] = [textOf("lines", spelled("A")), textOf("lines", ["Abrí la planilla vieja ahora."])];
    const open: DocumentPieces = {
      fields: before.fields,
      lists: { lines: [{ text: WORDS.A, extra: { como_decirlo: "bajito" } }] },
    };
    expect(incomingChanges(comparePieces(before, after), before, after, open)).toMatchObject([
      { now: `${WORDS.A} · Cómo decirlo: bajito`, safe: false },
    ]);
  });

  it("espera un lugar cuando ya no está la frase que seguía, y al elegirlo no la repite", () => {
    const list = "lines";
    const [before, after] = [textOf(list, spelled("ABC")), textOf(list, spelled("ACB"))];
    const open = textOf(list, ["Otra cosa muy distinta.", WORDS.B, WORDS.C]);
    const changes = incomingChanges(comparePieces(before, after), before, after, open);
    expect(changes).toMatchObject([{ picks: null, safe: false }]);
    expect(chosenPicks(changes, () => true, {})).toBeNull();
    const picks = chosenPicks(changes, () => true, { [changes[0]!.key]: { before: 1 } })!;
    expect(applyPicks(open, after, picks).lists[list]!.map(({ text }) => text)).toEqual([
      "Otra cosa muy distinta.",
      WORDS.C,
      WORDS.B,
    ]);
  });

  it("recuperar una frase que cambió de lugar la mueve al que se elige, sin repetirla", () => {
    const [source, open] = [
      textOf("lines", spelled("ACB")),
      textOf("lines", ["Otra cosa muy distinta.", WORDS.B, WORDS.C]),
    ];
    const texts = (place: PiecePlace) =>
      applyPicks(
        open,
        source,
        placedPicks(waitingPhrase("lines", source.lists.lines!, open.lists.lines!, 1), place),
      ).lists.lines!.map(({ text }) => text);
    expect(texts({ before: 1 })).toEqual(["Otra cosa muy distinta.", WORDS.C, WORDS.B]);
    expect(texts({ over: 0 })).toEqual([WORDS.C, WORDS.B]);
    expect(texts({ over: 2 })).toEqual(["Otra cosa muy distinta.", WORDS.B, WORDS.C]);
  });

  it.each(["openings", "closings"] as const)(
    "en %s, una alternativa que hoy es la elegida puede ir a cualquier lugar",
    (list) => {
      const [source, open] = [
        textOf(list, ["Abrí la planilla nueva.", "Compará los precios viejos."]),
        textOf(list, ["Compará los precios ahora.", "Abrí la planilla nueva."]),
      ];
      const waiting = waitingPhrase(list, source.lists[list]!, open.lists[list]!, 1);
      expect(waiting.leaves).toBe(0);
      const texts = (place: PiecePlace) =>
        applyPicks(open, source, placedPicks(waiting, place)).lists[list]!.map(({ text }) => text);
      expect(texts({ before: 2 })).toEqual([
        "Compará los precios ahora.",
        "Abrí la planilla nueva.",
        "Compará los precios viejos.",
      ]);
      expect(texts({ before: 1 })).toEqual([
        "Compará los precios ahora.",
        "Compará los precios viejos.",
        "Abrí la planilla nueva.",
      ]);
      expect(texts({ over: 1 })).toEqual(["Compará los precios ahora.", "Compará los precios viejos."]);
      expect(texts({ over: 0 })).toEqual(["Compará los precios viejos.", "Abrí la planilla nueva."]);
    },
  );

  it("si otro cambio pone la elegida, la que esperaba un lugar no queda dos veces", () => {
    const open = textOf("openings", [WORDS.A, WORDS.B]);
    const source = textOf("openings", [WORDS.C, WORDS.B, WORDS.A]);
    const picks = placedPicks({ list: "openings", from: 2, leaves: 0 }, { before: 2 }, [
      { list: "openings", from: 0, place: { before: 0 } },
    ]);
    const result = applyPicks(open, source, [{ list: "openings", from: 0, place: { before: 0 } }, ...picks]);
    expect(result.lists.openings!.map(({ text }) => text)).toEqual([WORDS.C, WORDS.B, WORDS.A]);
  });
});

it("keeps the explicit place of an extra opening when combining options", () => {
  const original = textOf("openings", spelled("AB"));
  const proposal = textOf("openings", spelled("BCA"));
  const changes = incomingChanges(comparePieces(original, proposal), original, proposal, original);
  const choices = Object.fromEntries(changes.map(({ key }) => [key, true]));
  const waiting = changes.find((change) => !change.picks && change.waiting)!;
  expect(optionPicks(original, proposal, choices, {})).toBeNull();
  const picks = optionPicks(original, proposal, choices, { [waiting.key]: { before: 0 } })!;
  expect(applyPicks(original, proposal, picks).lists.openings!.map(({ text }) => text)).toEqual(spelled("BCA"));
});

it.each([0, 1])("respeta la posición %i de dos comentarios sobre frases idénticas", (index) => {
  const before = textOf("lines", ["Abrí la planilla.", "Abrí la planilla."]);
  const after = textOf("lines", ["Abrí el archivo.", "Abrí el archivo."]);
  const changes = incomingChanges(comparePieces(before, after), before, after, before);
  const picks = chosenPicks(changes, (key) => [changes[index]!.key, changes[index + 2]!.key].includes(key), {}, [
    { list: "lines", from: index },
  ]);
  const texts = applyPicks(before, after, picks!).lists.lines!.map(({ text }) => text);
  expect(texts).toEqual([0, 1].map((i) => (i === index ? "Abrí el archivo." : "Abrí la planilla.")));
});
