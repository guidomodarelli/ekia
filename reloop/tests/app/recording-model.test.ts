/** «Para grabar» and «Recursos para compartir» without the page: what a script saved before them has, when a video
 * promises something, how the hooks are named, file sizes and the requests for Claude. */
import { describe, expect, it } from "vitest";
import {
  EMPTY_PLAN,
  EMPTY_RESOURCES,
  formatFileSize,
  followHook,
  descriptionRequest,
  planOf,
  promisesResources,
  resourceRequest,
  resourcesOf,
} from "../../web/src/app/routes/preproduction/recording-model.ts";

describe("what a script has", () => {
  it("a script saved before these fields has empty ones", () => {
    expect(planOf({})).toEqual(EMPTY_PLAN);
    expect(resourcesOf({})).toEqual(EMPTY_RESOURCES);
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

describe("the requests for Claude", () => {
  it("asks for a caption without replacing the lines", () => {
    expect(descriptionRequest("Un <em>guion</em> de prueba")).toMatch(
      /«Un guion de prueba».*solo descripcion.*No cambies el guion/,
    );
  });

  it("the resource names the word, what is sent and what is missing", () => {
    const request = resourceRequest("Un guion", { palabra: "GUIA", que: "la guía en PDF" });
    expect(request).toContain("«GUIA»");
    expect(request).toContain("la guía en PDF");
    expect(request).toContain("el mensaje para mandarlo y la pregunta");
    expect(resourceRequest("Un guion", { palabra: "", que: "" })).toContain("lo que promete");
  });
});
