/**
 * What a script is for, how it is built and what it asks at the end: the request copied for Claude says what the person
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
import { anotherVersionRequest, scriptRequest } from "../../web/src/app/routes/preproduction/script-text.ts";
import {
  SCRIPT_REQUEST_TYPES,
  SCRIPT_SHAPES,
  SUGGESTED_BY_INTENT,
} from "../../web/src/server/storage/script-intent.ts";

describe("the request copied for Claude", () => {
  it("keeps the first sentence as it always was", () => {
    expect(scriptRequest(30, "Mi idea")).toMatch(/^Armame un guion de 30 segundos con esta idea: Mi idea\n/);
  });

  it("says what was chosen with the exact value that goes in guion.json", () => {
    const request = scriptRequest(45, "Mi idea", null, { intent: "educar", shape: "error_propio" });
    expect(request).toContain('"intencion": "educar"');
    expect(request).toContain('"forma": "error_propio"');
    expect(request).toContain("no me lo vuelvas a preguntar");
    expect(request).not.toContain("Todavía no elegí para qué es");
    expect(request).not.toContain("Todavía no elegí el formato");
  });

  it("asks Claude to show options, recommend one and wait, when the person left «Que Claude proponga»", () => {
    const request = scriptRequest(30, "Mi idea");
    expect(request).toMatch(
      /Todavía no elegí para qué es: antes de escribir, mostrame las 4 opciones \(educar, inspirar, entretener o vender\), marcá cuál recomendás y por qué en una línea, y esperá que yo elija.*"intencion"/,
    );
    expect(request).toMatch(
      /Todavía no elegí el formato: antes de escribir, mostrame los formatos.*marcá cuál recomendás y por qué en una línea, y esperá que yo elija.*"forma"/,
    );
    expect(request).toContain("No escribas el guion hasta que yo haya elegido lo que falta");
    expect(request).not.toContain('"intencion": "');
  });

  it("always leaves the type of hook to the chat, with options and a recommendation", () => {
    for (const choices of [
      { intent: "", shape: "" },
      { intent: "educar", shape: "tip" },
    ])
      expect(scriptRequest(30, "Mi idea", null, choices)).toContain(
        "El tipo de gancho lo elijo en el chat: antes de escribir, mostrame opciones de gancho, marcá cuál recomendás",
      );
  });

  it("treats the chosen one as decided and still asks for the other", () => {
    const request = scriptRequest(30, "Mi idea", null, { intent: "vender", shape: "" });
    expect(request).toContain('"intencion": "vender"');
    expect(request).toContain("Todavía no elegí el formato");
    expect(request).not.toContain("Todavía no elegí para qué es");
  });

  it("always leaves the request at the end to Claude, and keeps the idea id sentence", () => {
    const request = scriptRequest(30, "Mi idea", "abc123", { intent: "vender", shape: "oferta" });
    expect(request).toContain('"pedido"');
    expect(request).toContain('Sale de la idea abc123 de la página Ideas: poné "idea_id": "abc123" en el guion.json.');
  });

  it("«Otra versión» keeps the intention, the format and the request of the script", () => {
    const request = anotherVersionRequest("Mi <em>guion</em>", 30, {
      intencion: "vender",
      forma: "oferta",
      pedido: "mensaje",
    });
    expect(request).toContain('"Mi guion" (30 s)');
    expect(request).toContain('"intencion": "vender"');
    expect(request).toContain('"forma": "oferta"');
    expect(request).toContain('"pedido"');
    expect(request).toContain('"tipo": "mensaje"');
    expect(anotherVersionRequest("Viejo", 30, { intencion: "", forma: "", pedido: "" })).not.toContain("intencion");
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
