// @vitest-environment node
/** Guiones: the scripts Claude writes (`preproduction.py`), what the page edits, the trash and the speaking pace. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;
const SCRIPT_ID = "20261129-120000";

const script = {
  titulo: "Un <b>guion</b>",
  ganchos: [{ dice: "Hola <em>vos</em>", sugerido: true }, { dice: "Otro gancho" }],
  partes: [
    { texto: "Primera línea", formato: "cara" },
    { texto: "Segunda", formato: "inventado" },
  ],
  cierre: "¿Y vos?",
  segundos: 30,
};

beforeAll(async () => {
  reloop = await startTestServer();
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Script = {
  id: string;
  titulo: string;
  ganchos: { dice: string; sugerido: boolean }[];
  partes: { formato: string }[];
  estado: string;
  editado: number;
};

describe("scripts", () => {
  it("saves what Claude sends, cleaned, and lists it", async () => {
    const [saved, body] = await reloop.json<Script>("PUT", `/api/preproduction/scripts/${SCRIPT_ID}`, { json: script });
    expect(saved).toBe(200);
    expect([body.titulo, body.ganchos[0]!.dice, body.partes[1]!.formato, body.estado]).toEqual([
      "Un <em>guion</em>",
      "Hola <em>vos</em>",
      "cara",
      "por grabar",
    ]);
    const [listed, list] = await reloop.json<{ guiones: { id: string; palabras: number }[]; ritmoPorDefecto: number }>(
      "GET",
      "/api/preproduction",
    );
    expect([listed, list.ritmoPorDefecto, list.guiones.map((row) => row.id)]).toEqual([200, 2.7, [SCRIPT_ID]]);
    expect(list.guiones[0]!.palabras).toBe(7);
  });

  it("edits from the page, and answers 409 with the current script when Claude saved in between", async () => {
    const [, current] = await reloop.json<Script>("GET", `/api/preproduction/scripts/${SCRIPT_ID}`);
    const [edited, afterEdit] = await reloop.json<Script>("POST", `/api/preproduction/scripts/${SCRIPT_ID}`, {
      json: { estado: "grabado", editado_base: current.editado },
    });
    expect([edited, afterEdit.estado]).toEqual([200, "grabado"]);
    const [conflict, body] = await reloop.json<{ conflicto: boolean; guion: Script }>(
      "POST",
      `/api/preproduction/scripts/${SCRIPT_ID}`,
      {
        json: { estado: "por grabar", editado_base: current.editado - 100 },
      },
    );
    expect([conflict, body.conflicto, body.guion.estado]).toEqual([409, true, "grabado"]);
  });

  it("refuses a script without hooks and a missing one", async () => {
    expect(await reloop.json("PUT", "/api/preproduction/scripts/20261129-130000", { json: { titulo: "x" } })).toEqual([
      400,
      { error: "Al guion le faltan los ganchos o las partes" },
    ]);
    expect(await reloop.json("GET", "/api/preproduction/scripts/20261129-130000")).toEqual([
      404,
      { error: "Ese guion no existe (¿lo borraste?)" },
    ]);
    expect(await reloop.json("GET", "/api/preproduction/nada")).toEqual([404, { error: "No encontrado" }]);
  });

  it("sends to the trash and brings back", async () => {
    const [deleted, afterDelete] = await reloop.json<{ borrados: number; guiones: unknown[] }>(
      "POST",
      "/api/preproduction/delete",
      { json: { ids: [SCRIPT_ID] } },
    );
    expect([deleted, afterDelete.borrados, afterDelete.guiones]).toEqual([200, 1, []]);
    const [restored, afterRestore] = await reloop.json<{ restaurados: number }>("POST", "/api/preproduction/restore", {
      json: { ids: [SCRIPT_ID, "x"] },
    });
    expect([restored, afterRestore.restaurados]).toEqual([200, 1]);
  });

  it("needs the computer", async () => {
    expect(await online.json("GET", "/api/preproduction")).toEqual([
      404,
      { error: "Ruta desconocida: GET /api/preproduction" },
    ]);
  });
});

describe("shots (how to record each line)", () => {
  const SHOTS_ID = "20261130-090000";
  const walkIn = { dice: "Esto <b>cambia</b>", plano: "medio", movimiento: "camina_hacia_camara" };
  const zoom = { plano: "medio", movimiento: "acercamiento", gesto: null, lugar: "" };
  const seated = { plano: "medio", angulo: "frontal", postura: "sentado", lugar: "sillón", inventado: "x" };
  const closeUp = {
    plano: "primer_plano",
    angulo: "tres_cuartos",
    movimiento: "en_mano",
    accion: "tira el expediente",
  };
  const withShots = {
    titulo: "Con tomas",
    ganchos: [{ dice: "Esto cambia todo", sugerido: true, tomas: [walkIn, zoom] }],
    partes: [{ texto: "Primera línea", tomas: [seated] }, { texto: "Segunda línea" }],
    variantes: [{ dice: "Otro gancho", tomas: [closeUp] }],
    cierre: "¿Y vos?",
    cierre_tomas: [closeUp],
  };
  type Shot = Record<string, string>;
  type ScriptWithShots = {
    editado: number;
    ganchos: { dice: string; tomas?: Shot[] }[];
    partes: { texto: string; tomas?: Shot[] }[];
    variantes: { dice: string; tomas?: Shot[] }[];
    cierre_tomas?: Shot[];
  };
  /** What Reloop keeps: the texts cleaned, `null` and "" left out, unknown fields dropped, nothing added. */
  const savedShots = {
    hook: [
      { dice: "Esto <em>cambia</em>", plano: "medio", movimiento: "camina_hacia_camara" },
      { plano: "medio", movimiento: "acercamiento" },
    ],
    line: [{ plano: "medio", angulo: "frontal", postura: "sentado", lugar: "sillón" }],
    other: [closeUp],
  };

  it("keeps the shots of the hook, the lines, the extra hooks and the final question, without inventing fields", async () => {
    const [status, saved] = await reloop.json<ScriptWithShots>("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, {
      json: withShots,
    });
    expect(status).toBe(200);
    expect(saved.ganchos[0]!.tomas).toEqual(savedShots.hook);
    expect(saved.partes[0]!.tomas).toEqual(savedShots.line);
    expect(saved.partes[1]!).not.toHaveProperty("tomas");
    expect(saved.variantes[0]!.tomas).toEqual(savedShots.other);
    expect(saved.cierre_tomas).toEqual(savedShots.other);
    const [, read] = await reloop.json<ScriptWithShots>("GET", `/api/preproduction/scripts/${SHOTS_ID}`);
    expect(read).toEqual(saved);
  });

  it("editing the texts from the page (as it sends them) keeps every shot", async () => {
    const [, current] = await reloop.json<ScriptWithShots>("GET", `/api/preproduction/scripts/${SHOTS_ID}`);
    const [status, edited] = await reloop.json<ScriptWithShots>("POST", `/api/preproduction/scripts/${SHOTS_ID}`, {
      json: {
        gancho: "Esto <em>cambia</em> todo",
        partes: ["Primera línea cambiada", "Segunda línea"],
        cierre: "¿Y vos qué hacés?",
        variantes: current.variantes.map((variant) => ({ ...variant, dice: `${variant.dice} cambiado` })),
        editado_base: current.editado,
      },
    });
    expect(status).toBe(200);
    expect([edited.ganchos[0]!.dice, edited.partes[0]!.texto, edited.variantes[0]!.dice]).toEqual([
      "Esto <em>cambia</em> todo",
      "Primera línea cambiada",
      "Otro gancho cambiado",
    ]);
    expect(edited.ganchos[0]!.tomas).toEqual(savedShots.hook);
    expect(edited.partes[0]!.tomas).toEqual(savedShots.line);
    expect(edited.variantes[0]!.tomas).toEqual(savedShots.other);
    expect(edited.cierre_tomas).toEqual(savedShots.other);
  });

  it("refuses a value off the list with where it is and what to write (400)", async () => {
    const wrongLine = { ...withShots, partes: [{ texto: "Una", tomas: [{ plano: "medio" }, { movimiento: "zoom" }] }] };
    expect(await reloop.json("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, { json: wrongLine })).toEqual([
      400,
      {
        error:
          "La línea 1, toma 2: «movimiento» dice «zoom», que no es un valor válido; usá uno de estos: fija, acercamiento, alejamiento, camina_hacia_camara, sigue, paneo, barrido, en_mano, orbita",
      },
    ]);
    const cases: [Record<string, unknown>, string][] = [
      [
        { ganchos: [{ dice: "Hola", tomas: [{ angulo: "de_costado" }] }] },
        "El gancho, toma 1: «angulo» dice «de_costado»",
      ],
      [
        { variantes: [{ dice: "Otro", tomas: [{ gesto: "baila" }] }] },
        "El gancho extra 2, toma 1: «gesto» dice «baila»",
      ],
      [{ cierre_tomas: [{ transicion: "fundido" }] }, "La pregunta final, toma 1: «transicion» dice «fundido»"],
      [{ cierre_tomas: { plano: "medio" } }, "Las tomas de la pregunta final tienen que ser una lista"],
      [{ cierre_tomas: ["medio"] }, "La pregunta final, toma 1: cada toma es un objeto"],
      [
        { cierre_tomas: Array.from({ length: 7 }, () => ({ plano: "medio" })) },
        "La pregunta final tiene 7 tomas y van hasta 6",
      ],
      [{ cierre_tomas: [{ lugar: 3 }] }, "La pregunta final, toma 1: «lugar» tiene que ser un texto"],
    ];
    for (const [change, message] of cases) {
      const [status, body] = await reloop.json<{ error: string }>("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, {
        json: { ...withShots, ...change },
      });
      expect([status, body.error.slice(0, message.length)]).toEqual([400, message]);
    }
    const [, stillThere] = await reloop.json<ScriptWithShots>("GET", `/api/preproduction/scripts/${SHOTS_ID}`);
    expect(stillThere.partes[0]!.texto).toBe("Primera línea cambiada");
  });
});

describe("pace", () => {
  it("keeps a human pace and refuses another", async () => {
    const [saved, pace] = await reloop.json<{ valor: number }>("PUT", "/api/preproduction/pace", {
      json: { valor: 2.456, fuente: "video" },
    });
    expect([saved, pace.valor]).toEqual([200, 2.46]);
    expect(await reloop.json("PUT", "/api/preproduction/pace", { json: { valor: 9 } })).toEqual([
      400,
      { error: "Ese ritmo no parece de una persona hablando (de 1,2 a 5 palabras por segundo)" },
    ]);
    expect(await reloop.json("DELETE", "/api/preproduction/pace")).toEqual([200, { ok: true }]);
  });

  it("a body that is not JSON is a 400 with the parser's message", async () => {
    const [status, body] = await reloop.json<{ error: string }>("PUT", "/api/preproduction/pace", {
      body: "{",
      headers: { "content-type": "application/json" },
    });
    expect(status).toBe(400);
    expect(body.error.length).toBeGreaterThan(0);
  });
});

describe("a script made from an idea («Crear guion» on Ideas)", () => {
  let linked: TestServer;

  beforeAll(async () => {
    linked = await startTestServer();
  });
  afterAll(async () => {
    await linked.stop();
  });

  type IdeaRow = { id: string; status: string };
  const newIdea = async (status = "new") =>
    (await linked.json<IdeaRow>("POST", "/api/ideas", { json: { title: "Pedido vago vs. claro", status } }))[1];
  const ideaStatus = async (id: string) =>
    (await linked.json<{ ideas: IdeaRow[] }>("GET", "/api/ideas"))[1].ideas.find((idea) => idea.id === id)?.status;

  it("remembers the idea it came from, lists it, and puts a new idea «doing»", async () => {
    const idea = await newIdea();
    const [saved, body] = await linked.json<Script & { idea_id: string }>(
      "PUT",
      "/api/preproduction/scripts/20261130-100000",
      { json: { ...script, idea_id: idea.id } },
    );
    expect([saved, body.idea_id]).toEqual([200, idea.id]);
    const [, list] = await linked.json<{ guiones: { id: string; idea_id: string }[] }>("GET", "/api/preproduction");
    expect(list.guiones.find((row) => row.id === "20261130-100000")?.idea_id).toBe(idea.id);
    expect(await ideaStatus(idea.id)).toBe("doing");

    // saved again with --id and without idea_id (another round of Claude): it still remembers it
    const [, again] = await linked.json<{ idea_id: string }>("PUT", "/api/preproduction/scripts/20261130-100000", {
      json: script,
    });
    expect(again.idea_id).toBe(idea.id);
  });

  it("leaves an idea that was already done as it was, and a script without an idea has none", async () => {
    const done = await newIdea("done");
    await linked.json("PUT", "/api/preproduction/scripts/20261130-110000", { json: { ...script, idea_id: done.id } });
    expect(await ideaStatus(done.id)).toBe("done");
    const [, plain] = await linked.json<{ idea_id: string }>("PUT", "/api/preproduction/scripts/20261130-120000", {
      json: script,
    });
    expect(plain.idea_id).toBe("");
  });

  it("refuses a script from an idea that is not there, saving nothing", async () => {
    expect(
      await linked.json("PUT", "/api/preproduction/scripts/20261130-130000", {
        json: { ...script, idea_id: "000000000000" },
      }),
    ).toEqual([
      404,
      {
        error:
          "La idea de la que sale el guion (idea_id 000000000000) no existe: sacá idea_id o mirá las ideas con ideas.py list.",
      },
    ]);
    expect((await linked.request("GET", "/api/preproduction/scripts/20261130-130000")).status).toBe(404);
  });
});
