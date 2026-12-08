/** «Para grabar» and «Recursos para compartir» without the page: what a script saved before them has, when a video
 * promises something, how the hooks are named, file sizes and the requests copied for Claude. */
import { describe, expect, it } from "vitest";
import {
  EMPTY_PLAN,
  EMPTY_RESOURCES,
  formatFileSize,
  followHook,
  hookChoices,
  isPlanEmpty,
  planRequest,
  planOf,
  promisesResources,
  resourceRequest,
  resourcesOf,
} from "../../web/src/app/routes/preproduction/recording-model.ts";
import {
  anotherVersionRequest,
  EASY_TO_RECORD,
  extraHookRequest,
  scriptRequest,
} from "../../web/src/app/routes/preproduction/script-text.ts";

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
  it("G1 is the chosen hook and the extra ones follow, numbered as they are saved (an empty one is not offered and takes no number)", () => {
    const long = "Esto cambia la forma en que grabás todos tus videos desde hoy mismo y para siempre";
    expect(hookChoices([long, "", "Otro gancho"])).toEqual([
      { number: 1, label: "G1 · Esto cambia la forma en que grabás todos tus…" },
      { number: 2, label: "G2 · Otro gancho" },
    ]);
  });
});

describe("the recommended hook when the extra hooks change", () => {
  // the extra hooks are identified by the key of their row: [10, 11] are G2 and G3
  it.each([
    ["none stays none", null, [10, 11], [11], null],
    ["G1 never moves", 1, [10, 11], [11], 1],
    ["removing G2 while G2 is recommended leaves none", 2, [10, 11], [11], null],
    ["removing G2 while G3 is recommended moves it to G2", 3, [10, 11], [11], 2],
    ["removing G3 while G2 is recommended changes nothing", 2, [10, 11], [10], 2],
    ["removing G3 while G3 is recommended leaves none", 3, [10, 11], [10], null],
    ["a hook added at the end moves nothing", 2, [10], [10, 12], 2],
    ["a hook that was not saved (G3 recommended with one extra hook) stays as it is", 3, [10], [10], 3],
    ["every extra hook emptied: a recommended extra hook leaves none", 3, [10, 11], [], null],
  ] as const)("%s", (_name, recommended, before, after, left) => {
    expect(
      followHook(recommended, before, after),
      "ERROR: la recomendación no siguió al mismo gancho. POR QUÉ: se guarda por número y quitar o vaciar un gancho cambia el número de los que siguen. CÓMO: followHook (recording-model.ts) busca la fila recomendada entre las de antes y devuelve su número entre las de ahora, o null si ya no está.",
    ).toBe(left);
  });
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
  it.each([
    ["a script", scriptRequest(30, "Mi idea")],
    ["another version", anotherVersionRequest("Un guion", 30)],
    ["another hook", extraHookRequest("Un guion")],
    ["«Para grabar»", planRequest("20261208-120000", "Un guion")],
  ])("%s asks for something simple to record, with what is already at hand", (_name, request) => {
    expect(
      request,
      "ERROR: el pedido no dice que grabar sea simple. POR QUÉ: Claude propone objetos que hay que conseguir o armar. CÓMO: sumale EASY_TO_RECORD (script-text.ts).",
    ).toContain(EASY_TO_RECORD);
  });

  it("«Para grabar» proposes the simpler shot to the person, because saving it does not change the shots", () => {
    const request = planRequest("20261208-120000", "Un guion");
    expect(request).toContain("Si una toma pide más que eso, proponeme en el chat una versión más simple");
  });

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
