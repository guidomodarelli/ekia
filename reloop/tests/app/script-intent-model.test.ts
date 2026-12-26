/**
 * What a script is for, how it is built and what it asks at the end: the request for Claude says what the person
 * chose with the exact value of guion.json (or asks Claude to propose it and say which), the menus put the suggested
 * options first without hiding the rest, and the last line is named by the request.
 */
import { describe, expect, it } from "vitest";
import { scriptSentences } from "../../web/src/app/routes/preproduction/reading/reading-match.ts";
import {
  closingTexts,
  intentLabel,
  requestGroups,
  shapeGroups,
  shapeLabel,
} from "../../web/src/app/routes/preproduction/script-intent-model.ts";
import { scriptRequest } from "../../web/src/app/routes/preproduction/script-text.ts";
import {
  SCRIPT_REQUEST_TYPES,
  SCRIPT_SHAPES,
  SUGGESTED_BY_INTENT,
} from "../../web/src/server/storage/script-intent.ts";

describe("the request for Claude", () => {
  it("opens with the range and its reference, and keeps the limit the person writes", () => {
    expect(
      scriptRequest(60, "Mostrá cómo se hace en 40 segundos como máximo"),
      "ERROR: el pedido perdió el rango o el límite explícito. POR QUÉ: la persona puede poner un máximo. CÓMO: conservá su idea en scriptRequest de script-text.ts.",
    ).toMatch(
      /^Armame un guion de 50–70 s \(60 de referencia\) con esta idea: Mostrá cómo se hace en 40 segundos como máximo\n/,
    );
  });

  it("says what was chosen with its exact value", () => {
    const request = scriptRequest(45, "Mi idea", null, { intent: "educar", shape: "error_propio" });
    expect(request).toContain("Para qué es: Educar (intencion educar)");
    expect(request).toContain("Formato: Mi error más grande (forma error_propio)");
    expect(request).not.toContain("sin elegir");
  });

  it("says what is still open, for Claude to choose it with the person", () => {
    expect(scriptRequest(30, "Mi idea")).toContain("Para qué es: sin elegir\nFormato: sin elegir");
  });

  it("carries the idea's id and nothing the person did not ask", () => {
    const origin = { kind: "idea", id: "abc123", title: "Mi idea" } as const;
    expect(scriptRequest(0, "Mi idea", origin, { intent: "vender", shape: "oferta" })).toBe(
      "Armame un guion de duración libre con esta idea: Mi idea\n\nPara qué es: Vender (intencion vender)\nFormato: Oferta (forma oferta)\n\nSale de la idea abc123 de la página Ideas.",
    );
  });
});

describe("the menus", () => {
  it("put the formats the intention suggests first and keep all the others below", () => {
    const [suggested, others] = shapeGroups("vender");
    expect(suggested?.heading).toBe("Sugeridos para vender");
    expect(suggested?.options.map((option) => option.value)).toEqual(SUGGESTED_BY_INTENT.vender.shapes);
    const all = [...(suggested?.options ?? []), ...(others?.options ?? [])].map((option) => option.value);
    expect([...all].sort()).toEqual(Object.keys(SCRIPT_SHAPES).sort());
    expect(new Set(all).size).toBe(all.length);
  });

  it("show every format in one list when Claude proposes the intention", () => {
    const groups = shapeGroups("");
    expect(groups.map((group) => group.heading)).toEqual(["Todos los formatos"]);
    expect(groups[0]?.options).toHaveLength(Object.keys(SCRIPT_SHAPES).length);
  });

  it("tell apart the formats that look alike", () => {
    const hints = new Map(
      shapeGroups("").flatMap((group) => group.options.map((option) => [option.value, option.hint])),
    );
    for (const value of ["error", "error_propio", "lista", "aprendizajes", "comparacion", "expectativa_realidad"])
      expect([value, !!hints.get(value as keyof typeof SCRIPT_SHAPES)]).toEqual([value, true]);
  });

  it("do the same with the requests", () => {
    const [suggested, others] = requestGroups("inspirar");
    expect(suggested?.options.map((option) => option.value)).toEqual(SUGGESTED_BY_INTENT.inspirar.requests);
    expect((suggested?.options.length ?? 0) + (others?.options.length ?? 0)).toBe(
      Object.keys(SCRIPT_REQUEST_TYPES).length,
    );
  });

  it("read a value as the person does, and nothing from one that is not on the list", () => {
    expect([
      intentLabel("entretener"),
      shapeLabel("antes_despues"),
      shapeLabel("storytelling"),
      intentLabel(""),
    ]).toEqual(["Entretener", "Antes y después", "", ""]);
  });
});

describe("the last line of the script", () => {
  it("is a «pregunta final» only when the request is a question (and for a script saved before requests)", () => {
    expect(closingTexts("pregunta").name).toBe("Pregunta final");
    expect(closingTexts("").name).toBe("Pregunta final");
    expect(closingTexts(undefined).phrase).toBe("la pregunta final");
  });

  it("is an optional closing phrase with no request, and a closing with any other one", () => {
    expect(closingTexts("ninguno")).toMatchObject({ name: "Frase final", phrase: "la frase final" });
    expect(closingTexts("ninguno").placeholder).toMatch(/si querés/);
    expect(closingTexts("guardar")).toMatchObject({ name: "Cierre", phrase: "el cierre" });
    expect(closingTexts("guardar").placeholder).toContain("que lo guarde");
  });

  it("names the reader's chip", () => {
    const sentences = scriptSentences({ hooks: ["Hola."], lines: ["Una."], closing: "Guardalo." }, "Cierre");
    expect(sentences.at(-1)?.chip).toBe("Cierre");
  });
});
