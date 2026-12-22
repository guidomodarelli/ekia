// @vitest-environment node
/**
 * «Para grabar» and «Recursos para compartir» of a script: what Claude saves (`preproduction.py save`), what the page
 * corrects, what an old script without them does and what is refused. The files of the resources have their own file
 * (`script-files.test.ts`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

const SCRIPT_ID = "20261208-090000";
const script = {
  titulo: "Guion de prueba",
  ganchos: [{ dice: "Primer gancho", sugerido: true }],
  variantes: [{ dice: "Segundo gancho" }, { dice: "Tercer gancho" }],
  partes: [{ texto: "Primera línea" }, { texto: "Segunda línea" }],
  cierre: "Comentá GUIA.",
  segundos: 30,
};

type RecordingPlan = { gancho: number | null; porque: string; preparar: string[]; orden: string[] };
type Resources = { archivos: unknown[]; mensaje: string; pregunta: string };
type Saved = { editado: number; para_grabar: RecordingPlan; recursos: Resources };

const save = (id: string, extra: Record<string, unknown> = {}) =>
  reloop.json<Saved>("PUT", `/api/preproduction/scripts/${id}`, { json: { ...script, ...extra } });
const edit = (id: string, change: Record<string, unknown>, base?: number) =>
  reloop.json<Saved & { error?: string }>("POST", `/api/preproduction/scripts/${id}`, {
    json: { ...change, ...(base === undefined ? {} : { editado_base: base }) },
  });

describe("para_grabar", () => {
  it("saves the recommended hook, why, what to prepare and the order, as plain text", async () => {
    const [status, saved] = await save(SCRIPT_ID, {
      para_grabar: {
        gancho: 2,
        porque: "  Arranca con <b>el problema</b>   y no con el nombre ",
        preparar: ["Camisa lisa", "  ", "Hoja impresa con la lista"],
        orden: ["Primero el cierre", "Después el gancho"],
      },
    });
    expect(status).toBe(200);
    expect(saved.para_grabar).toEqual({
      gancho: 2,
      porque: "Arranca con <b>el problema</b> y no con el nombre",
      preparar: ["Camisa lisa", "Hoja impresa con la lista"],
      orden: ["Primero el cierre", "Después el gancho"],
    });
    expect((await reloop.json<Saved>("GET", `/api/preproduction/scripts/${SCRIPT_ID}`))[1].para_grabar).toEqual(
      saved.para_grabar,
    );
  });

  it("sending null for the whole plan or the whole resources empties them, as null does in each field", async () => {
    const id = "20261208-090200";
    await save(id, {
      para_grabar: { gancho: 1, porque: "Motivo", preparar: ["Camisa"], orden: ["Uno"] },
      recursos: { mensaje: "Hola", pregunta: "¿Cómo?" },
    });
    const [status, emptied] = await edit(id, { para_grabar: null, recursos: null });
    expect(
      [status, emptied.para_grabar, emptied.recursos],
      "ERROR: «para_grabar»: null o «recursos»: null no los vació. POR QUÉ: preproduction.py los deja pasar y el contrato dice que null vacía, como en cada campo. CÓMO: recordingPlanOf y resourcesOf (web/src/server/storage) tratan null como vacío.",
    ).toEqual([
      200,
      { gancho: null, porque: "", preparar: [], orden: [] },
      { archivos: [], mensaje: "", pregunta: "" },
    ]);
  });

  it("a script saved without it opens with an empty one", async () => {
    const [, plain] = await save("20261208-090100");
    expect(plain.para_grabar).toEqual({ gancho: null, porque: "", preparar: [], orden: [] });
    expect(plain.recursos).toEqual({ archivos: [], mensaje: "", pregunta: "" });
  });

  it("saving again without it keeps it, and the fields that are sent replace only themselves", async () => {
    const [, again] = await save(SCRIPT_ID);
    expect(again.para_grabar.preparar).toEqual(["Camisa lisa", "Hoja impresa con la lista"]);
    const [, changed] = await save(SCRIPT_ID, { para_grabar: { porque: "Otra razón", orden: [] } });
    expect(changed.para_grabar).toEqual({
      gancho: 2,
      porque: "Otra razón",
      preparar: ["Camisa lisa", "Hoja impresa con la lista"],
      orden: [],
    });
    const [, cleared] = await save(SCRIPT_ID, { para_grabar: { gancho: null } });
    expect(cleared.para_grabar.gancho).toBeNull();
  });

  it("the page corrects it with the version it had and keeps what it does not send", async () => {
    const [, current] = await save("20261208-090200", {
      para_grabar: { gancho: 1, porque: "Va primero", orden: ["A"] },
    });
    const [status, edited] = await edit(
      "20261208-090200",
      { para_grabar: { preparar: ["Lámpara"], orden: ["A", "B"] } },
      current.editado,
    );
    expect(status).toBe(200);
    expect(edited.para_grabar).toEqual({ gancho: 1, porque: "Va primero", preparar: ["Lámpara"], orden: ["A", "B"] });
    expect(edited.editado).toBeGreaterThan(current.editado);
  });

  it.each([
    ["a hook that is not 1, 2 or 3", { gancho: 4 }, "«para_grabar.gancho» dice «4»"],
    ["a hook that is a text", { gancho: "dos" }, "«para_grabar.gancho» dice «dos»"],
    ["a list that is not a list", { preparar: "camisa" }, "«para_grabar.preparar» tiene que ser una lista"],
    [
      "a list with an item that is not text",
      { orden: ["a", 3] },
      "«para_grabar.orden» tiene que ser una lista de textos",
    ],
    ["too many items", { preparar: Array.from({ length: 13 }, (_, index) => `cosa ${index}`) }, "hasta 12"],
    ["a why that is not text", { porque: ["x"] }, "«para_grabar.porque» tiene que ser un texto"],
  ])("refuses %s, saving nothing", async (_name, plan, message) => {
    const id = "20261208-090300";
    const [status, answer] = await save(id, { para_grabar: plan });
    expect(status).toBe(400);
    expect((answer as unknown as { error: string }).error).toContain(message);
    expect(await reloop.json("GET", `/api/preproduction/scripts/${id}`)).toEqual([
      404,
      { error: "Ese guion no existe (¿lo borraste?)" },
    ]);
  });

  it("refuses «para_grabar» that is not an object", async () => {
    const [status, answer] = await save("20261208-090400", { para_grabar: ["x"] });
    expect([status, (answer as unknown as { error: string }).error]).toEqual([
      400,
      "«para_grabar» tiene que ser un objeto con gancho, porque, preparar y orden",
    ]);
  });

  it.each([
    [
      { para_grabar: { porque: "p".repeat(420) } },
      "Para grabar, el porqué del gancho tiene 420 caracteres y se admiten hasta 400: acortá el texto",
    ],
    [
      { para_grabar: { preparar: ["Camisa", "i".repeat(201)] } },
      "Para grabar, la cosa para preparar 2 tiene 201 caracteres y se admiten hasta 200: acortá el texto",
    ],
    [
      { para_grabar: { orden: ["o".repeat(230)] } },
      "Para grabar, el paso 1 tiene 230 caracteres y se admiten hasta 200: acortá el texto",
    ],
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
    const [, kept] = await save(id, { para_grabar: { porque: "Va primero" }, recursos: { mensaje: "Hola" } });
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
