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

/** How many times a text appears in the request. */
const times = (request: string, text: string) => request.split(text).length - 1;

describe("the request copied for Claude", () => {
  it("opens with the range and preserves the reference even when the person sets a different limit", () => {
    const request = scriptRequest(60, "Mostrá cómo se hace en 40 segundos como máximo");
    expect(
      request,
      "ERROR: el pedido perdió el rango o el límite explícito. POR QUÉ: la persona puede poner un máximo. CÓMO: conservá su idea en scriptRequest de script-text.ts.",
    ).toMatch(/^Armame un guion de 50–70 s con esta idea: Mostrá cómo se hace en 40 segundos como máximo\n/);
    expect(
      request,
      "ERROR: el centro quedó como meta. POR QUÉ: el rango evita ajustes artificiales. CÓMO: revisá scriptGuidance en script-text.ts.",
    ).toContain(
      'Guardá 60 en "segundos" como referencia. No rellenes ni recortes para llegar a ese número. Si te indico otro límite, respetalo aunque quede fuera del rango.',
    );
  });

  it("says what was chosen with the exact value that goes in guion.json, as decided", () => {
    const request = scriptRequest(45, "Mi idea", null, { intent: "educar", shape: "error_propio" });
    expect(request).toContain('Para qué es: Educar ("intencion": "educar")');
    expect(request).toContain('Formato: Mi error más grande ("forma": "error_propio")');
    expect(request).not.toContain("Para qué es: sin elegir");
    expect(request).not.toContain("Formato: sin elegir");
    expect(request).toContain("Lo ya elegido no me lo vuelvas a preguntar");
  });

  it("lists what is still open: the intention and the format when left in «Que Claude proponga»", () => {
    const request = scriptRequest(30, "Mi idea");
    expect(request).toContain(
      'Para qué es: sin elegir (su valor va en "intencion"; son educar, inspirar, entretener o vender)',
    );
    expect(request).toContain('Formato: sin elegir (su valor va en "forma")');
    expect(request).not.toContain('"intencion": "');
  });

  it("always leaves the hook and the request at the end to the chat", () => {
    for (const choices of [
      { intent: "", shape: "" },
      { intent: "educar", shape: "tip" },
    ]) {
      const request = scriptRequest(30, "Mi idea", null, choices);
      expect(request).toContain("Gancho: sin elegir");
      expect(request).toContain('Pedido del final: sin elegir (su valor va en "pedido" → "tipo"; el cierre lo cumple)');
    }
  });

  it("asks once to show options, recommend one with why, wait, and group the questions in two rounds", () => {
    const request = scriptRequest(30, "Mi idea");
    expect(times(request, "marcá cuál recomendás y por qué en una línea")).toBe(1);
    expect(times(request, "esperá mi respuesta")).toBe(1);
    expect(request).toContain(
      "Juntá las preguntas en dos tandas como máximo: primero para qué es y el formato (lo que falte), después el gancho y el pedido.",
    );
    expect(request).toContain("No escribas el guion hasta que yo haya elegido");
    expect(request).toContain("«elegí vos»");
  });

  it("is short: the idea, the four decisions and one paragraph of instructions", () => {
    expect(scriptRequest(30, "Mi idea").split("\n\n")).toHaveLength(3);
    expect(
      scriptRequest(
        30,
        "Mi idea",
        { kind: "idea", id: "abc", title: "Mi idea" },
        { intent: "vender", shape: "oferta" },
      ).split("\n\n"),
    ).toHaveLength(4);
  });

  it("keeps the idea id sentence", () => {
    const request = scriptRequest(
      30,
      "Mi idea",
      { kind: "idea", id: "abc123", title: "Mi idea" },
      { intent: "vender", shape: "oferta" },
    );
    expect(request).toContain('Sale de la idea abc123 de la página Ideas: poné "idea_id": "abc123" en el guion.json.');
  });

  it("«Otra versión» keeps the intention, the format and the request of the script", () => {
    const request = anotherVersionRequest("Mi <em>guion</em>", 30, {
      intencion: "vender",
      forma: "oferta",
      pedido: "mensaje",
    });
    expect(
      request,
      "ERROR: falta el rango del guion original. POR QUÉ: cambia la versión. CÓMO: usá durationRange en anotherVersionRequest de script-text.ts.",
    ).toContain('"Mi guion" (25–35 s)');
    expect(request).toContain('"intencion": "vender"');
    expect(request).toContain('"forma": "oferta"');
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
