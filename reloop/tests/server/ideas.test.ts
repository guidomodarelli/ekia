// @vitest-environment node
/**
 * Ideas (`/api/ideas`): the ideas the person tells Claude (or writes on the page) and keeps for later. One document in the
 * bucket (`ideas/ideas.json`), which `tools/ideas.py` and the page read and write through these routes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Idea = {
  id: string;
  title: string;
  body: string;
  tags: string[];
  status: string;
  createdAt: string;
  updatedAt: string;
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MISSING_IDEA = { error: "Esa idea no existe (¿la borraste?)" };

describe("ideas", () => {
  it("starts empty", async () => {
    expect(await reloop.json("GET", "/api/ideas")).toEqual([200, { ideas: [] }]);
  });

  it("creates an idea with its defaults, keeps it in ideas/ideas.json and lists the newest first", async () => {
    const [created, first] = await reloop.json<Idea>("POST", "/api/ideas", {
      json: { title: "  Reel sobre   errores de edición  " },
    });
    expect(created).toBe(200);
    expect(first).toMatchObject({ title: "Reel sobre errores de edición", body: "", tags: [], status: "new" });
    expect(first.id).toMatch(/^[a-f0-9]{12}$/);
    expect(first.createdAt).toMatch(ISO_UTC);
    expect(first.updatedAt).toBe(first.createdAt);

    const longBody = "Primera línea\n\n" + "Un texto largo. ".repeat(400);
    const [, second] = await reloop.json<Idea>("POST", "/api/ideas", {
      json: { title: "Para dueños de pymes", body: longBody, tags: ["público", " pymes ", "público", ""] },
    });
    expect([second.body, second.tags]).toEqual([longBody.trim(), ["público", "pymes"]]);

    const [listed, list] = await reloop.json<{ ideas: Idea[] }>("GET", "/api/ideas");
    expect([listed, list.ideas.map((idea) => idea.id)]).toEqual([200, [second.id, first.id]]);
    const stored = await reloop.bucket.get("ideas/ideas.json");
    expect((await stored!.json<{ ideas: Idea[] }>()).ideas.map((idea) => idea.title)).toEqual([
      "Reel sobre errores de edición",
      "Para dueños de pymes",
    ]);
  });

  it("edits only the fields it gets, keeps when it was created and moves updatedAt", async () => {
    const [, idea] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Una idea", body: "Texto" } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const [edited, afterEdit] = await reloop.json<Idea>("PATCH", `/api/ideas/${idea.id}`, {
      json: { status: "doing", tags: ["contenido"] },
    });
    expect(edited).toBe(200);
    expect(afterEdit).toMatchObject({ title: "Una idea", body: "Texto", status: "doing", tags: ["contenido"] });
    expect(afterEdit.createdAt).toBe(idea.createdAt);
    expect(afterEdit.updatedAt > idea.updatedAt).toBe(true);

    const [, cleared] = await reloop.json<Idea>("PATCH", `/api/ideas/${idea.id}`, {
      json: { title: "Otro título", body: "" },
    });
    expect([cleared.title, cleared.body, cleared.status]).toEqual(["Otro título", "", "doing"]);
  });

  it("deletes an idea, and a missing one answers 404", async () => {
    const [, idea] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Para borrar" } });
    expect(await reloop.json("DELETE", `/api/ideas/${idea.id}`)).toEqual([200, { ok: true, id: idea.id }]);
    const [, list] = await reloop.json<{ ideas: Idea[] }>("GET", "/api/ideas");
    expect(list.ideas.some((one) => one.id === idea.id)).toBe(false);
    expect(await reloop.json("DELETE", `/api/ideas/${idea.id}`)).toEqual([404, MISSING_IDEA]);
    expect(await reloop.json("PATCH", `/api/ideas/${idea.id}`, { json: { status: "done" } })).toEqual([
      404,
      MISSING_IDEA,
    ]);
  });

  it("refuses what is not an idea, saying why", async () => {
    expect(await reloop.json("POST", "/api/ideas", { json: { body: "sin título" } })).toEqual([
      400,
      { error: "A la idea le falta el título (title): una frase corta que la nombre." },
    ]);
    expect(await reloop.json("POST", "/api/ideas", { json: { title: "x".repeat(161) } })).toEqual([
      400,
      { error: "El título tiene 161 caracteres y van hasta 160: lo demás ponelo en el texto (body)." },
    ]);
    expect(await reloop.json("POST", "/api/ideas", { json: { title: "Idea", status: "lista" } })).toEqual([
      400,
      { error: "El estado «lista» no existe: usá new, doing, done o discarded." },
    ]);
    expect(await reloop.json("POST", "/api/ideas", { json: { title: "Idea", tags: "público" } })).toEqual([
      400,
      { error: 'Las etiquetas (tags) van como una lista de textos: ["público", "reels"].' },
    ]);
    expect(await reloop.json("POST", "/api/ideas", { body: "no es json" })).toEqual([
      400,
      { error: 'Mandá la idea como un objeto JSON: {"title": "…"}.' },
    ]);
    const [, idea] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Una más" } });
    expect(await reloop.json("PATCH", `/api/ideas/${idea.id}`, { json: {} })).toEqual([
      400,
      { error: "No mandaste nada para cambiar: van title, body, tags o status." },
    ]);
    expect(await reloop.json("PATCH", `/api/ideas/${idea.id}`, { json: { title: "   " } })).toEqual([
      400,
      { error: "A la idea le falta el título (title): una frase corta que la nombre." },
    ]);
  });

  it("needs the computer", async () => {
    expect(await online.json("GET", "/api/ideas")).toEqual([404, { error: "Ruta desconocida: GET /api/ideas" }]);
  });
});
