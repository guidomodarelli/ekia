/** «Para grabar» and «Recursos para compartir» without the page: what a script saved before them has, when a video
 * promises something, how the hooks are named, file sizes and the requests copied for Claude. */
import { describe, expect, it } from "vitest";
import {
  EMPTY_PLAN,
  EMPTY_RESOURCES,
  formatFileSize,
  hookAfterRemoving,
  hookChoices,
  isPlanEmpty,
  planRequest,
  planOf,
  promisesResources,
  resourceRequest,
  resourcesOf,
} from "../../web/src/app/routes/preproduction/recording-model.ts";

describe("what a script has", () => {
  it("a script saved before these fields has empty ones", () => {
    expect(planOf({})).toEqual(EMPTY_PLAN);
    expect(resourcesOf({})).toEqual(EMPTY_RESOURCES);
    expect(isPlanEmpty(planOf({}))).toBe(true);
  });

  it("a plan with only a hook or only a list is not empty; blank texts count as nothing", () => {
    expect(isPlanEmpty({ ...EMPTY_PLAN, gancho: 2 })).toBe(false);
    expect(isPlanEmpty({ ...EMPTY_PLAN, orden: ["Primero el cierre"] })).toBe(false);
    expect(isPlanEmpty({ gancho: null, porque: "  ", preparar: [""], orden: [" "] })).toBe(true);
  });
});

describe("when a video promises something", () => {
  const nothing = EMPTY_RESOURCES;

  it("asking to comment a word promises it, whatever else is loaded", () => {
    expect(promisesResources("comenta", nothing)).toBe(true);
  });

  it("anything already loaded in the resources keeps them on screen, so changing the request never hides content", () => {
    expect(promisesResources("guardar", nothing)).toBe(false);
    expect(promisesResources("", nothing)).toBe(false);
    expect(promisesResources("guardar", { ...nothing, mensaje: "Acá está" })).toBe(true);
    expect(promisesResources("ninguno", { ...nothing, pregunta: "¿Qué te pareció?" })).toBe(true);
    expect(
      promisesResources("seguime", {
        ...nothing,
        archivos: [{ id: "a".repeat(32), nombre: "guia.pdf", tipo: "application/pdf", bytes: 10 }],
      }),
    ).toBe(true);
  });
});

describe("the hooks as the page numbers them", () => {
  it("G1 is the chosen hook and the extra ones follow; long ones are cut and empty ones are not offered", () => {
    const long = "Esto cambia la forma en que grabás todos tus videos desde hoy mismo y para siempre";
    expect(hookChoices([long, "", "Otro gancho"])).toEqual([
      { number: 1, label: "G1 · Esto cambia la forma en que grabás todos tus…" },
      { number: 3, label: "G3 · Otro gancho" },
    ]);
  });
});

describe("the recommended hook when a hook is removed", () => {
  it.each([
    [null, 2, null],
    [1, 2, 1],
    [2, 2, null],
    [3, 2, 2],
    [2, 3, 2],
    [3, 3, null],
  ])(
    "recommending G%s and removing G%s leaves %s (the same hook, or none if it was that one)",
    (recommended, removed, left) => {
      expect(hookAfterRemoving(recommended as 1 | 2 | 3 | null, removed)).toBe(left);
    },
  );
});

describe("file sizes", () => {
  it.each([
    [0, "0 KB"],
    [900, "1 KB"],
    [340 * 1024, "340 KB"],
    [1.2 * 1024 * 1024, "1,2 MB"],
    [10 * 1024 * 1024, "10 MB"],
  ])("%d bytes read %s", (bytes, text) => {
    expect(formatFileSize(bytes)).toBe(text);
  });
});

describe("the requests copied for Claude", () => {
  it("«Para grabar» names the script, says what to write and how to save it", () => {
    const request = planRequest("20261208-120000", "Un <em>guion</em> de prueba");
    expect(request).toContain('"Un guion de prueba"');
    expect(request).toContain("20261208-120000");
    expect(request).toContain('"para_grabar": {"gancho": 1, "porque": "…", "preparar": ["…"], "orden": ["…"]}');
    expect(request).toContain("preproduction.py recording 20261208-120000 para-grabar.json");
  });

  it("the resource names the word, what is sent and what is missing", () => {
    const request = resourceRequest("20261208-120000", "Un guion", { palabra: "GUIA", que: "la guía en PDF" });
    expect(request).toContain("«GUIA»");
    expect(request).toContain("la guía en PDF");
    expect(request).toContain('"recursos": {"archivos": ["ruta/del/archivo.pdf"], "mensaje": "…", "pregunta": "…"}');
    expect(request).toContain("preproduction.py recording 20261208-120000 recursos.json");
    expect(resourceRequest("20261208-120000", "Un guion", { palabra: "", que: "" })).toContain("lo que promete");
  });
});
