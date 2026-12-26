/** When to offer resources, how to show file sizes and what to ask the assistant. */
import { describe, expect, it } from "vitest";
import {
  formatFileSize,
  descriptionRequest,
  promisesResources,
  resourceRequest,
} from "../../web/src/app/routes/preproduction/recording-model.ts";

import { EMPTY_RESOURCES } from "../../web/src/server/storage/script-resources.ts";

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
