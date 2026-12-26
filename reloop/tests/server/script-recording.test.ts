// @vitest-environment node
/** Resources saved by the assistant and edited from the script page. Files have their own tests. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

const script = {
  titulo: "Guion de prueba",
  ganchos: [{ dice: "Primer gancho" }],
  variantes: [{ dice: "Segundo gancho" }, { dice: "Tercer gancho" }],
  partes: [{ texto: "Primera línea" }, { texto: "Segunda línea" }],
  cierre: "Comentá GUIA.",
  segundos: 30,
};

type Resources = { archivos: unknown[]; mensaje: string; pregunta: string };
type Saved = { editado: number; recursos: Resources };

const save = (id: string, extra: Record<string, unknown> = {}) =>
  reloop.json<Saved>("PUT", `/api/preproduction/scripts/${id}`, { json: { ...script, ...extra } });
const edit = (id: string, change: Record<string, unknown>, base?: number) =>
  reloop.json<Saved & { error?: string }>("POST", `/api/preproduction/scripts/${id}`, {
    json: { ...change, ...(base === undefined ? {} : { editado_base: base }) },
  });

describe("script resources", () => {
  it("clears both fields when sending null", async () => {
    const id = "20261208-090200";
    await save(id, {
      recursos: { mensaje: "Hola", pregunta: "¿Cómo?" },
    });
    const [status, emptied] = await edit(id, { recursos: null });
    expect([status, emptied.recursos]).toEqual([200, { archivos: [], mensaje: "", pregunta: "" }]);
  });

  it("starts with empty resources", async () => {
    const [, plain] = await save("20261208-090100");
    expect(plain.recursos).toEqual({ archivos: [], mensaje: "", pregunta: "" });
  });

  it.each([
    [
      { recursos: { mensaje: "m".repeat(1001) } },
      "El mensaje para mandar con los archivos tiene 1001 caracteres y se admiten hasta 1000: acortá el texto",
    ],
    [
      { recursos: { pregunta: "q".repeat(301) } },
      "La pregunta que sigue tiene 301 caracteres y se admiten hasta 300: acortá el texto",
    ],
  ])("refuses a text over its limit instead of cutting it: %#", async (change, message) => {
    const id = "20261208-090500";
    const [, kept] = await save(id, { recursos: { mensaje: "Hola" } });
    const [saveStatus, saveAnswer] = await save(id, change);
    expect([saveStatus, (saveAnswer as unknown as { error: string }).error]).toEqual([400, message]);
    const [editStatus, editAnswer] = await edit(id, change, kept.editado);
    expect([editStatus, (editAnswer as unknown as { error: string }).error]).toEqual([400, message]);
    expect((await reloop.json("GET", `/api/preproduction/scripts/${id}`))[1]).toEqual(kept);
  });
});

describe("recursos: the message and the question", () => {
  const RESOURCES_ID = "20261208-091000";

  it("saves the message and the follow-up question as plain text, with its line breaks", async () => {
    const [, saved] = await save(RESOURCES_ID, {
      recursos: { mensaje: "¡Hola!\r\n\r\n\r\nAcá  está <tu> guía & más", pregunta: "¿Qué parte te costó más?" },
    });
    expect(saved.recursos).toEqual({
      archivos: [],
      mensaje: "¡Hola!\n\nAcá está <tu> guía & más",
      pregunta: "¿Qué parte te costó más?",
    });
  });

  it("each field absent keeps what the script had; the page edits one at a time", async () => {
    const [, kept] = await save(RESOURCES_ID, { recursos: { pregunta: "¿Y ahora?" } });
    expect(kept.recursos.mensaje).toBe("¡Hola!\n\nAcá está <tu> guía & más");
    const [, again] = await save(RESOURCES_ID);
    expect(again.recursos.pregunta).toBe("¿Y ahora?");
    const [status, edited] = await edit(RESOURCES_ID, { recursos: { mensaje: "Nuevo mensaje" } }, again.editado);
    expect([status, edited.recursos.mensaje, edited.recursos.pregunta]).toEqual([200, "Nuevo mensaje", "¿Y ahora?"]);
  });

  it("refuses what is not text or not an object, saving nothing", async () => {
    const [status, answer] = await save("20261208-091100", { recursos: { mensaje: 4 } });
    expect([status, (answer as unknown as { error: string }).error]).toEqual([
      400,
      "«recursos.mensaje» tiene que ser un texto",
    ]);
    const [objectStatus, objectAnswer] = await save("20261208-091100", { recursos: "x" });
    expect([objectStatus, (objectAnswer as unknown as { error: string }).error]).toEqual([
      400,
      "«recursos» tiene que ser un objeto con archivos, mensaje y pregunta",
    ]);
  });
});
