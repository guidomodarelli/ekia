import { describe, expect, it } from "vitest";
import { protectedWordCount, timesThere, wordsLost, type Protection } from "../../web/src/comun/protections.ts";
import { countDialogueWords } from "../../web/src/comun/spoken-text.ts";
import { countWords } from "../../web/src/server/storage/short-text.ts";

const words = (part: string, quote: string, id = quote): Protection => ({ id, mode: "words", part, quote, at: "" });
const meaning = (part: string, quote: string): Protection => ({
  ...words(part, quote),
  mode: "meaning",
  condition: "x",
});
const script = (hooks: string[], body: string[], closing = "", extra: string[] = []) => ({
  ganchos: [{ dice: hooks[0] }],
  variantes: hooks.slice(1).map((dice) => ({ dice })),
  partes: body.map((texto) => ({ texto })),
  cierre: closing,
  cierres_extra: extra,
});

const count = (content: ReturnType<typeof script>, ...protections: Protection[]) =>
  protectedWordCount(content, protections, countWords);

const inIdea = (body: string, quote: string) => timesThere("ideas", { title: "", body }, words("body", quote));

describe("the protected words of a text", () => {
  it("are found without looking at marks nor spaces, only in their part", () => {
    const content = script(["Mirá <em>la hora</em>"], ["la  hora y la&nbsp;hora", "La hora"]);
    expect(timesThere("scripts", content, words("body", "la hora"))).toBe(1);
    expect(timesThere("scripts", content, words("hook", "Mirá la hora"))).toBe(1);
    expect(timesThere("scripts", content, words("closing", "la hora"))).toBe(0);
    expect(timesThere("ideas", { title: "La hora", body: "- **La** hora" }, words("body", "La hora"))).toBe(1);
  });

  it.each([
    ["15", "Ahorrás 150 minutos", 0],
    ["15", "Ahorrás <em>15</em>0 minutos", 0],
    ["15", "Son 15.000 pesos", 0],
    ["15", "Son 2,15 pesos", 0],
    ["15", "Son 15. Y otros 15, o 15", 3],
    ["15 minutos", "Ahorrás 115 minutos", 0],
    ["15 minutos", "Ahorrás <em>15</em>  minutos.", 1],
    ["no", "Eso nos sirve, en la mano", 0],
    ["no", "Eso nos sirve. ¿O <em>no</em>?", 1],
    ["no va", "Es una nova", 0],
    ["nova", "Eso no va", 0],
    ["año", "Los años", 0],
    ["la &amp; b", "la & b", 0],
    ["la & b", "la &amp; b", 1],
    ["hora, no", "hora,no", 1],
  ])("«%s» in «%s» is there %i times", (quote, text, times) => {
    expect(timesThere("scripts", script([], [text]), words("body", quote))).toBe(times);
  });

  it("the ones of an idea stay apart between lines, items and cells", () => {
    expect(inIdea("- uno\n- dos", "uno dos")).toBe(1);
    expect(inIdea("|uno|dos|\n|---|---|\n|tres|cuatro|", "uno dos tres")).toBe(1);
    expect(inIdea("**15**0 casos", "15")).toBe(0);
    expect(inIdea("## no\n\nva", "no va")).toBe(1);
  });

  it("are lost when one of them goes, not when they move or were already missing", () => {
    const before = script(["Uno"], ["la hora", "la hora"], "Chau");
    const lost = (after: object, protection: Protection) =>
      wordsLost("scripts", [protection], before, after as Record<string, unknown>).length;
    expect(lost(script(["Uno"], ["la hora"]), words("body", "la hora"))).toBe(1);
    expect(lost(script(["Uno"], ["x", "y la hora, la hora"]), words("body", "la hora"))).toBe(0);
    expect(lost(script(["Dos", "Uno"], []), words("hook", "Uno"))).toBe(0);
    expect(lost(script(["Uno"], []), words("body", "no estaba"))).toBe(0);
    expect(lost(script(["Uno"], [], "Hola"), meaning("closing", "Chau"))).toBe(0);
  });
});

describe("the time the protected words need", () => {
  it.each(["[mirá a cámara] Abrí la foto.", "Abrí la foto [pausa]"])(
    "conserva el límite de la acotación al medir «%s»",
    (phrase) => {
      expect(protectedWordCount(script([phrase], []), [words("hook", phrase)], countDialogueWords)).toBe(3);
    },
  );
  it("reconoce la acotación aunque una palabra tenga énfasis", () => {
    const phrase = "[mirá <em>a</em> cámara] Abrí la foto.";
    const content = script([phrase], []);
    expect(protectedWordCount(content, [words("hook", "mirá a cámara")], countDialogueWords)).toBe(0);
    expect(protectedWordCount(content, [words("hook", "Abrí la foto")], countDialogueWords)).toBe(3);
  });

  it("cuenta una acotación literal dentro de una cita aunque la protección no abarque las comillas", () => {
    const content = script(["Decí «[mirá a cámara]» en voz alta."], []);
    const protectedText = [words("hook", "mirá a cámara")];
    expect(protectedWordCount(content, protectedText, countDialogueWords)).toBe(3);
  });

  it("is the longest version: one opening, the body and the main closing", () => {
    const content = script(["uno dos", "uno dos tres"], ["cuatro cinco", "seis"], "siete ocho", [
      "nueve diez once doce",
    ]);
    const all = [words("hook", "uno dos"), words("hook", "tres"), words("body", "cuatro cinco")];
    expect(count(content, ...all)).toBe(5);
    expect(count(content, words("closing", "siete ocho"), words("closing", "nueve diez once doce"))).toBe(2);
    expect(count(content, meaning("body", "cuatro cinco"))).toBe(0);
    expect(count(content)).toBe(0);
  });

  it("counts every time a phrase is said, and once the words two protections share", () => {
    const twice = script(["uno"], ["cuatro <em>cinco</em> seis, cuatro cinco seis"]);
    expect(count(twice, words("body", "cuatro cinco seis"))).toBe(6);
    expect(count(twice, words("body", "cuatro cinco"), words("body", "cinco seis"))).toBe(6);
  });

  it("does not count them inside a longer word or figure", () => {
    expect(count(script(["uno"], ["150 casos y 15 dudas"]), words("body", "15"))).toBe(1);
  });

  it("counts once a phrase that is inside another", () => {
    const content = script(["uno"], ["cuatro cinco seis"]);
    expect(count(content, words("body", "cuatro cinco seis"), words("body", "cinco"))).toBe(3);
    expect(count(content, words("body", "cinco", "a"), words("body", "cinco", "b"))).toBe(1);
  });
});
