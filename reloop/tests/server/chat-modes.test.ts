// @vitest-environment node
/** What the person wants from Faro limits what an answer can bring, also when the assistant gets it wrong. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { versionStamp } from "../../web/src/comun/document-selection.ts";
import type { DocumentHistory } from "../../web/src/comun/revisions.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(() => reloop.stop());

const asClaude = { headers: { "x-reloop-author": "claude" } };
const QUESTION = "¿Qué hacemos con esta frase?";
let count = 0;
const newId = () => `dddddddd${String(count++).padStart(4, "0")}`;

async function ok<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}

const pathOf = (id: string) => `/api/preproduction/scripts/${id}`;
const read = (id: string) => ok<Script>("GET", pathOf(id));
const candidatesOf = async (kind: string, id: string) =>
  (await ok<DocumentHistory>("GET", `/api/history/${kind}/${id}`)).candidates;
async function newScript(): Promise<Script> {
  const id = `20261229-15${String(count++).padStart(4, "0")}`;
  const partes = [{ texto: "Abrí las dos planillas." }, { texto: "Compará la hora y el nombre." }];
  await ok(
    "PUT",
    pathOf(id),
    { titulo: "Dos planillas", ganchos: [{ dice: "¿Cuál es la última?" }], partes },
    asClaude,
  );
  return read(id);
}

/** Asks about «la hora» and answers the messages of now. */
async function ask(script: Script, mode?: string, more: object = {}): Promise<{ id: string; messages: ChatMessage[] }> {
  const id = newId();
  const version = versionStamp("scripts", script);
  const place = { field: "body-2", before: "Compará", after: "yelnombre.", version, alone: true };
  const draft = { id, text: QUESTION, provider: "claude", quote: "la hora", place, ...(mode ? { mode } : {}), ...more };
  return { id, ...(await ok<{ messages: ChatMessage[] }>("POST", `${pathOf(script.id)}/chat`, draft)) };
}
const reply = (script: Script, answers: string, json: object = {}) =>
  reloop.json<{ messages: ChatMessage[]; error?: string }>("POST", `${pathOf(script.id)}/chat/reply`, {
    json: { answers, message: "Listo.", ...json },
    ...asClaude,
  });
const swap = (message: string) => ({ replace: [{ message, text: "el horario" }] });
const options = (message: string) => ({ alternatives: [{ approach: "Más corta", ...swap(message) }] });

describe("what an answer can bring in each mode", () => {
  it.each(["talk", "critique", "review"])("%s only talks: any change is refused and nothing is kept", async (mode) => {
    const script = await newScript();
    const { id, messages } = await ask(script, mode);
    expect(messages.at(-1)).toMatchObject({ mode, text: QUESTION });
    for (const change of [swap(id), options(id)]) {
      const [status, { error }] = await reply(script, id, change);
      expect({ status, error }).toMatchObject({ status: 400, error: expect.stringContaining("sin propuesta") });
    }
    expect(await candidatesOf("scripts", script.id)).toEqual([]);
    const [status, { messages: answered }] = await reply(script, id);
    expect(status).toBe(200);
    expect(answered.at(-1)).not.toHaveProperty("proposal");
    expect(await read(script.id)).toEqual(script);
  });

  it("edit brings a change to review, and explore only alternatives", async () => {
    const edited = await newScript();
    const editing = await ask(edited, "edit");
    expect((await reply(edited, editing.id, swap(editing.id)))[0]).toBe(200);
    expect(await candidatesOf("scripts", edited.id)).toHaveLength(1);
    expect(await read(edited.id)).toEqual(edited);

    const explored = await newScript();
    const exploring = await ask(explored, "explore");
    const [status, { error }] = await reply(explored, exploring.id, swap(exploring.id));
    expect({ status, error }).toMatchObject({ status: 400, error: expect.stringContaining("alternativas") });
    expect(await candidatesOf("scripts", explored.id)).toEqual([]);
    expect((await reply(explored, exploring.id, options(exploring.id)))[0]).toBe(200);
    expect(await candidatesOf("scripts", explored.id)).toHaveLength(1);
    expect(await read(explored.id)).toEqual(explored);
  });

  it("without a mode Faro can propose, or ask what was meant without proposing anything", async () => {
    const script = await newScript();
    const { id, messages } = await ask(script);
    expect(messages.at(-1)).not.toHaveProperty("mode");
    const [refused, { error }] = await reply(script, id, { clarify: true, ...swap(id) });
    expect({ refused, error }).toMatchObject({ refused: 400, error: expect.stringContaining("precisión") });
    expect(await candidatesOf("scripts", script.id)).toEqual([]);
    const [status, { messages: asked }] = await reply(script, id, { clarify: true });
    expect(status).toBe(200);
    expect(asked.at(-1)).toMatchObject({ author: "claude", clarify: true });
    expect(await read(script.id)).toEqual(script);

    const again = await ask(script);
    expect((await reply(script, again.id, swap(again.id)))[0]).toBe(200);
  });

  it("a change goes only with the message that wanted one, never with one that was taken back", async () => {
    const script = await newScript();
    const editing = await ask(script, "edit");
    const talking = await ask(script, "talk");
    expect((await reply(script, talking.id, swap(talking.id)))[0]).toBe(400);
    const [status, { messages }] = await reply(script, talking.id, swap(editing.id));
    expect(status).toBe(200);
    expect(messages.at(-1)).toMatchObject({ answers: [editing.id, talking.id] });

    const other = await newScript();
    const cancelled = await ask(other, "edit");
    await ok("POST", `${pathOf(other.id)}/chat/cancel`);
    const later = await ask(other, "talk");
    expect((await reply(other, later.id, swap(cancelled.id)))[0]).toBe(400);
    expect(await candidatesOf("scripts", other.id)).toEqual([]);
  });

  it("asking again keeps the mode, and an unknown one or another one with the same id is refused", async () => {
    const script = await newScript();
    const { id } = await ask(script, "critique");
    await ok("POST", `${pathOf(script.id)}/chat/cancel`);
    const { messages } = await ok<{ messages: ChatMessage[] }>("POST", `${pathOf(script.id)}/chat/retry`, {
      provider: "codex",
    });
    expect(messages).toMatchObject([{ id, mode: "critique", provider: "codex" }]);

    const post = (json: object) => reloop.json<{ error: string }>("POST", `${pathOf(script.id)}/chat`, { json });
    const [unknown, { error }] = await post({ id: newId(), text: "Hola", provider: "claude", mode: "constructor" });
    expect({ unknown, error }).toMatchObject({ unknown: 400, error: expect.stringContaining("modo") });
    expect((await post({ id, text: QUESTION, provider: "claude", mode: "edit" }))[0]).toBe(409);
    expect((await post({ id, text: QUESTION, provider: "claude", mode: "critique" }))[0]).toBe(200);
  });

  it("an idea is not written again when the person only wanted an opinion", async () => {
    const idea = await ok<Idea>("POST", "/api/ideas", { title: "El vago", body: "Come papas fritas." });
    const path = `/api/ideas/${idea.id}`;
    const [talking, editing] = [newId(), newId()];
    await ok("POST", `${path}/messages`, { id: talking, text: QUESTION, provider: "claude", mode: "critique" });
    const waiting = async () =>
      (await ok<{ ideas: { id: string; version: string }[] }>("GET", "/api/ideas/pending-chats")).ideas.find(
        ({ id }) => id === idea.id,
      )!;
    const rewrite = async (answers: string) =>
      reloop.json<Idea>("POST", `${path}/reply`, {
        json: { answers, message: "Listo.", version: (await waiting()).version, body: "Come pochoclos." },
        ...asClaude,
      });
    expect((await rewrite(talking))[0]).toBe(400);
    expect(await candidatesOf("ideas", idea.id)).toEqual([]);
    await ok("POST", `${path}/reply`, { answers: talking, message: "Le falta un final." }, asClaude);

    await ok("POST", `${path}/messages`, { id: editing, text: QUESTION, provider: "claude", mode: "edit" });
    const [status, saved] = await rewrite(editing);
    expect({ status, body: saved.body }).toEqual({ status: 200, body: "Come papas fritas." });
    expect(await candidatesOf("ideas", idea.id)).toHaveLength(1);
  });

  it("a critique leaves the formal reading of the script as it was", async () => {
    const script = await newScript();
    const verdicts = () => ok("GET", `${pathOf(script.id)}/verdicts`);
    const before = await verdicts();
    const { id } = await ask(script, "critique");
    expect((await reply(script, id, { message: "Está aprobado, 10 de 10." }))[0]).toBe(200);
    expect(await verdicts()).toEqual(before);
  });
});
