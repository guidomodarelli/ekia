/**
 * Guiones' pure rules: what «Copiar guion» copies, how long the script takes at the person's rate, how «Leer mientras
 * grabo» splits the script into sentences and how it decides that what the person said is the whole sentence.
 */
import { describe, expect, it } from "vitest";
import {
  alignWords,
  normalizeWord,
  scriptSentences,
  splitSentence,
} from "../../web/src/app/routes/preproduction/reading/reading-match.ts";
import {
  countWords,
  formatScriptDate,
  measureScript,
  scriptTextToCopy,
  storedTextOf,
} from "../../web/src/app/routes/preproduction/script-text.ts";

const said = (text: string) => text.split(/\s+/).map(normalizeWord).filter(Boolean);
const target = (text: string) => said(text);

describe("script-text", () => {
  it("copies a script with one hook as the title and one sentence per paragraph", () => {
    expect(
      scriptTextToCopy({
        title: "Mi guion",
        hook: "Arranco fuerte. ¿Sabés por qué?",
        extraHooks: [""],
        lines: ["Una línea.", ""],
        closing: "¿Y vos?",
      }),
    ).toEqual({ text: "Mi guion\n\n\nArranco fuerte.\n\n¿Sabés por qué?\n\nUna línea.\n\n¿Y vos?", hooks: 1 });
  });

  it("does not split an abbreviation followed by a number", () => {
    expect(
      scriptTextToCopy({ title: "T", hook: "Mirá el ej. 3 de hoy.", extraHooks: [], lines: [], closing: "" }).text,
    ).toBe("T\n\n\nMirá el ej. 3 de hoy.");
  });

  it("keeps a multi-sentence opening under one number when copying and reading the three versions", () => {
    const hooks = ["¿Pagaste de más? Mirá acá.", "Casi pagué dos veces.", "¿Ves el error? Está en la fecha."] as const;
    const lines = ["Compará las dos facturas."];
    const closing = "¿Te pasó?";

    expect(
      scriptTextToCopy({ title: "Facturas", hook: hooks[0], extraHooks: hooks.slice(1), lines, closing }),
      "ERROR: se perdió o cambió una frase al copiar. POR QUÉ: el número identifica la apertura completa. CÓMO: agrupá por gancho en scriptTextToCopy.",
    ).toStrictEqual({
      text: [
        "GANCHO 1\n\n¿Pagaste de más?\n\nMirá acá.",
        "GANCHO 2\n\nCasi pagué dos veces.",
        "GANCHO 3\n\n¿Ves el error?\n\nEstá en la fecha.",
        "GUION (igual para los 3)\n\nCompará las dos facturas.",
        "¿Te pasó?",
      ].join("\n\n\n"),
      hooks: 3,
    });
    expect(
      scriptSentences({ hooks, lines, closing }).map(({ chip, html }) => [chip, html]),
      "ERROR: se perdió o cambió una frase al leer. POR QUÉ: el número identifica la apertura completa. CÓMO: agrupá por gancho en scriptSentences.",
    ).toStrictEqual([
      ["Gancho 1 de 3", "¿Pagaste de más?"],
      ["Gancho 1 de 3", "Mirá acá."],
      ["Gancho 2 de 3", "Casi pagué dos veces."],
      ["Gancho 3 de 3", "¿Ves el error?"],
      ["Gancho 3 de 3", "Está en la fecha."],
      ["Frase 1 de 1", "Compará las dos facturas."],
      ["Pregunta final", "¿Te pasó?"],
    ]);
  });

  it("counts words without tags or entities and measures against the requested length", () => {
    expect(countWords("Hola <em>mundo</em> &amp; vos")).toBe(3);
    expect(measureScript(["uno dos tres cuatro", "cinco seis"], 2, 3)).toEqual({
      starts: [0, 2],
      words: 6,
      seconds: 3,
      close: true,
    });
    expect(measureScript(["uno"], 1, 30).close).toBe(false);
  });

  it.each([
    [54, 2, 30, true],
    [66, 2, 30, true],
    [99, 2.25, 40, true],
    [45, 2.5, 20, true],
    [66, 2.4, 25, true],
    [53, 2, 30, false],
    [67, 2, 30, false],
  ] as const)("checks %i words at %f words/s against %i s before rounding", (words, rate, goal, close) => {
    const lines = ["Mirá.", "dato ".repeat(words - 2), "Guardalo."];

    expect(
      measureScript(lines, rate, goal).close,
      "ERROR: margen de duración incorrecto. POR QUÉ: los extremos del ±10 % también cuentan. CÓMO: compará el total sin redondear en script-text.ts.",
    ).toBe(close);
  });

  it("keeps only the key-word marks when saving an edited line", () => {
    expect(storedTextOf('Hola <b>fuerte</b> <em class="x">clave</em><br>y &amp; más')).toBe(
      "Hola fuerte <em>clave</em> y & más",
    );
  });

  it("writes the date short: today, yesterday or the day", () => {
    const now = new Date(2026, 10, 29, 12, 0);
    expect(formatScriptDate(new Date(2026, 10, 29, 9, 5).getTime() / 1000, now)).toBe("hoy 09:05");
    expect(formatScriptDate(new Date(2026, 10, 28, 9, 5).getTime() / 1000, now)).toBe("ayer 09:05");
    expect(formatScriptDate(new Date(2026, 10, 2, 9, 5).getTime() / 1000, now)).toBe("2/11");
  });
});

describe("reading-match", () => {
  it("splits a long sentence at the comma closest to the middle, never inside a key word", () => {
    expect(
      splitSentence(
        "Esto es una frase muy larga que tiene muchas palabras, y después sigue con otra parte igual de larga que no termina.",
      ),
    ).toEqual([
      "Esto es una frase muy larga que tiene muchas palabras,",
      "y después sigue con otra parte igual de larga que no termina.",
    ]);
    expect(splitSentence("Corta. Otra corta.")).toEqual(["Corta.", "Otra corta."]);
  });

  it("lists the hooks first (marked for Trial Reels when there are several), then the body and the question", () => {
    const sentences = scriptSentences({
      hooks: ["Gancho uno.", "Gancho dos."],
      lines: ["Línea uno. Línea dos."],
      closing: "¿Y vos?",
    });
    expect(sentences.map((sentence) => sentence.chip)).toEqual([
      "Gancho 1 de 2",
      "Gancho 2 de 2",
      "Frase 1 de 2",
      "Frase 2 de 2",
      "Pregunta final",
    ]);
    expect(sentences[0]?.trial).toBe(true);
    expect(sentences[2]?.trial).toBe(false);
  });

  it("accepts the whole sentence with what the recognizer mishears", () => {
    expect(alignWords(target("Le pedí a Claude que lo edite"), said("le pedí a clod que lo edite")).complete).toBe(
      true,
    );
    expect(alignWords(target("Tengo 141 videos"), said("tengo ciento cuarenta y uno videos")).complete).toBe(true);
    expect(alignWords(target("Vale la pena probarlo hoy"), said("bale la pena probarlo oy")).complete).toBe(true);
  });

  it("says where the person stopped when a part is missing", () => {
    const alignment = alignWords(
      target("Primero mostrá el resultado y después contá el problema"),
      said("primero mostrá"),
    );
    expect(alignment.complete).toBe(false);
    expect(alignment.index).toBe(2);
  });
});
