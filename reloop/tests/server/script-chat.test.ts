// @vitest-environment node
/**
 * The conversation about a script (`/api/preproduction/scripts/:id/chat`) and what reaches Faro: each message once, only
 * for the assistant it was sent to, and never as a version of the script.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

const FIRST = "20261229-100000";
const SECOND = "20261229-110000";
const MISSING = [404, { error: "Ese guion no existe o está en la papelera." }];
const ALREADY_ANSWERED = [
  409,
  { error: "Esa conversación ya está respondida o la persona canceló el pedido: no cambié nada. Mirá pending-chats." },
];

const attribution =
  "ERROR: se perdió o se mezcló el modelo solicitado. POR QUÉ: pertenece solo a la respuesta de esa corrida de Codex. " +
  "CÓMO: revisá withReply en server/storage/document-chat.ts.";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
  for (const id of [FIRST, SECOND])
    await reloop.json("PUT", `/api/preproduction/scripts/${id}`, {
      json: { titulo: `Guion ${id}`, ganchos: [{ dice: "Mirá la hora." }], partes: [{ texto: "Compará." }] },
      headers: { "x-reloop-author": "claude" },
    });
});
afterAll(() => reloop.stop());

const chatOf = (id: string) => `/api/preproduction/scripts/${id}/chat`;
const post = (id: string, action: string, json: object = {}) =>
  reloop.json<{ messages: ChatMessage[] }>("POST", `${chatOf(id)}${action}`, { json });
const say = (id: string, message: string, text: string, provider = "claude", extra = {}) =>
  post(id, "", { id: message, text, provider, ...extra });
const conversation = async (id: string) =>
  (await reloop.json<{ messages: ChatMessage[] }>("GET", chatOf(id)))[1].messages;
const pending = async () =>
  (await reloop.json<{ scripts: { id: string }[] }>("GET", "/api/preproduction/chats"))[1].scripts.map(({ id }) => id);
const choose = (provider: string) => reloop.json("PUT", "/api/watch", { json: { provider } });
const texts = (messages: ChatMessage[]) => messages.map(({ author, text }) => [author, text]);

describe("the conversation about a script", () => {
  it("keeps each script's own, and a repeated send is the same message", async () => {
    const before = await reloop.json("GET", `/api/preproduction/scripts/${FIRST}`);
    const quote = "Mirá la hora.";
    const [status, sent] = await say(FIRST, "aaaaaaaaaaaa", "  ¿Se entiende\r\nel principio?  ", "claude", { quote });
    expect(status).toBe(200);
    expect(sent.messages).toHaveLength(1);
    expect(sent.messages[0]).toMatchObject({
      id: "aaaaaaaaaaaa",
      author: "person",
      text: "¿Se entiende\nel principio?",
      quote,
      provider: "claude",
    });
    expect((await say(FIRST, "aaaaaaaaaaaa", "¿Se entiende\nel principio?"))[1].messages).toHaveLength(1);
    expect((await say(FIRST, "aaaaaaaaaaaa", "Otro texto"))[0]).toBe(409);
    await say(SECOND, "bbbbbbbbbbbb", "¿Y este?");

    expect(texts(await conversation(FIRST))).toEqual([["person", "¿Se entiende\nel principio?"]]);
    expect(texts(await conversation(SECOND))).toEqual([["person", "¿Y este?"]]);
    expect(await pending()).toEqual([FIRST, SECOND]);
    // talking is not editing
    expect(await reloop.json("GET", `/api/preproduction/scripts/${FIRST}`)).toEqual(before);
    const [, history] = await reloop.json<{ revisions: unknown[] }>("GET", `/api/history/scripts/${FIRST}`);
    expect(history.revisions).toHaveLength(1);
  });

  it("keeps every message when several devices write at once", async () => {
    const id = "20261229-113000";
    await reloop.json("PUT", `/api/preproduction/scripts/${id}`, {
      json: { titulo: "Guion compartido", ganchos: [{ dice: "Mirá la hora." }], partes: [{ texto: "Compará." }] },
      headers: { "x-reloop-author": "claude" },
    });
    const ids = ["dddddddddd01", "dddddddddd02", "dddddddddd03"];
    const answers = await Promise.all(ids.map((message) => say(id, message, `Mensaje ${message}`)));
    expect(answers.map(([status]) => status)).toEqual([200, 200, 200]);
    const kept = await conversation(id);
    expect(kept).toHaveLength(ids.length);
    expect(new Set(kept.map((message) => message.id))).toEqual(new Set(ids));
    await post(id, "/cancel");
  });

  it("answers what Faro read, and what came in the middle keeps waiting", async () => {
    await say(FIRST, "aaaaaaaaaaab", "¿Y el cierre?");
    const [, answered] = await post(FIRST, "/reply", {
      answers: "aaaaaaaaaaaa",
      message: "Sí, se entiende.",
      requestedModel: "modelo-ajeno",
      requestedEffort: "high",
    });
    expect(answered.messages.at(-1), `${attribution}`).not.toHaveProperty("requestedModel");
    expect(answered.messages.at(-1), `${attribution}`).not.toHaveProperty("requestedEffort");
    expect(answered.messages.at(-1)).toMatchObject({ author: "claude", provider: "claude", answers: ["aaaaaaaaaaaa"] });
    expect(await pending()).toContain(FIRST);
    expect(await post(FIRST, "/reply", { answers: "aaaaaaaaaaaa", message: "De nuevo" })).toEqual(ALREADY_ANSWERED);
    await post(FIRST, "/reply", { answers: "aaaaaaaaaaab", message: "El cierre pregunta." });
    expect(await pending()).toEqual([SECOND]);
  });

  it("does not take a late answer to what the person cancelled, and asks again only when they want", async () => {
    const [, taken] = await post(SECOND, "/cancel");
    expect(taken.messages[0]).toMatchObject({ cancelled: true });
    expect(await pending()).toEqual([]);
    expect(await post(SECOND, "/reply", { answers: "bbbbbbbbbbbb", message: "Tarde" })).toEqual(ALREADY_ANSWERED);
    expect((await post(SECOND, "/cancel"))[0]).toBe(409);

    const [, again] = await post(SECOND, "/retry", { provider: "claude" });
    expect(again.messages).toHaveLength(1);
    expect(again.messages[0]).not.toHaveProperty("cancelled");
    expect(await pending()).toEqual([SECOND]);
  });

  it("never hands a message to an assistant it was not sent to", async () => {
    await choose("codex");
    expect(await pending()).toEqual([]);
    expect((await post(SECOND, "/retry", { provider: "codex" }))[1].messages[0]).toMatchObject({ provider: "codex" });
    expect(await pending()).toEqual([SECOND]);
    await choose("claude");
    expect(await pending()).toEqual([]);
    await post(SECOND, "/retry", { provider: "claude" });
  });

  it("shows an assistant only what was sent to it, and its answer leaves the rest waiting", async () => {
    const id = "20261229-115000";
    await reloop.json("PUT", `/api/preproduction/scripts/${id}`, {
      json: { titulo: "Dos asistentes", ganchos: [{ dice: "Mirá la hora." }], partes: [{ texto: "Compará." }] },
      headers: { "x-reloop-author": "claude" },
    });
    interface Waiting {
      id: string;
      messages: ChatMessage[];
      waiting: string[];
      answers: string;
    }
    const chat = async () =>
      (await reloop.json<{ scripts: Waiting[] }>("GET", "/api/preproduction/chats"))[1].scripts.find(
        (found) => found.id === id,
      );
    await say(id, "f00000000001", "Solo para Claude");
    await choose("codex");
    expect(await chat()).toBeUndefined();
    await say(id, "f00000000002", "Para ChatGPT", "codex");
    const seen = await chat();
    expect(seen).toMatchObject({ waiting: ["f00000000002"], answers: "f00000000002" });
    expect(texts(seen!.messages)).toEqual([["person", "Para ChatGPT"]]);
    await post(id, "/reply", { answers: seen!.answers, message: "Listo." });
    expect(await chat()).toBeUndefined();
    await choose("claude");
    // it comes before what was already answered
    expect(await chat()).toMatchObject({ waiting: ["f00000000001"], answers: "f00000000001" });

    // asking the other one is a new request: the answer on its way to the first is refused
    await choose("codex");
    await post(id, "/retry", { provider: "codex" });
    expect(await post(id, "/reply", { answers: "f00000000001", message: "De Claude" })).toEqual(ALREADY_ANSWERED);
    const moved = await chat();
    expect(moved!.waiting).toEqual(["f00000000001"]);
    // what already waits for the chosen one is not asked twice
    expect((await post(id, "/retry", { provider: "codex" }))[0]).toBe(409);
    const settings = { requestedModel: "modelo-de-prueba", requestedEffort: "medium" };
    const [, answered] = await post(id, "/reply", { answers: moved!.answers, message: "De ChatGPT", ...settings });
    expect(answered.messages.at(-1), `${attribution}`).toMatchObject({
      provider: "codex",
      answers: ["f00000000001"],
      ...settings,
    });
    expect(
      (await conversation(id)).filter((message) => message.requestedModel),
      `${attribution}`,
    ).toEqual([answered.messages.at(-1)]);
    expect(await chat()).toBeUndefined();

    // a message that joins what the other one is already answering: that answer did not read it
    await say(id, "f00000000003", "Después para Claude");
    await say(id, "f00000000004", "Después para ChatGPT", "codex");
    const reading = await chat();
    expect(reading!.waiting).toEqual(["f00000000004"]);
    await post(id, "/retry", { provider: "codex" });
    expect(await post(id, "/reply", { answers: reading!.answers, message: "Sin leer el otro" })).toEqual(
      ALREADY_ANSWERED,
    );
    const both = await chat();
    expect(both).toMatchObject({ waiting: ["f00000000003", "f00000000004"] });
    await post(id, "/reply", { answers: both!.answers, message: "Los dos." });

    // what was taken back from one never reaches the other, also once the conversation goes on
    await say(id, "f00000000005", "Cancelado para Claude");
    await post(id, "/cancel", {});
    await say(id, "f00000000006", "Uno para ChatGPT", "codex");
    await post(id, "/reply", { answers: "f00000000006", message: "Uno." });
    await say(id, "f00000000007", "Otro para ChatGPT", "codex");
    const later = texts((await chat())!.messages).map(([, text]) => text);
    expect(later).toContain("Uno para ChatGPT");
    expect(later).not.toContain("Cancelado para Claude");
    await choose("claude");
  });

  it("waits while the script is in the trash", async () => {
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [SECOND] } });
    expect(await pending()).toEqual([]);
    expect(await reloop.json("GET", chatOf(SECOND))).toEqual(MISSING);
    await reloop.json("POST", "/api/preproduction/restore", { json: { ids: [SECOND] } });
    expect(await pending()).toEqual([SECOND]);
  });

  it("goes with the script when the trash expires", async () => {
    const id = "20261229-114000";
    await reloop.json("PUT", `/api/preproduction/scripts/${id}`, {
      json: { titulo: "Guion vencido", ganchos: [{ dice: "Mirá la hora." }], partes: [{ texto: "Compará." }] },
      headers: { "x-reloop-author": "claude" },
    });
    await say(id, "eeeeeeeeeeee", "¿Se entiende?");
    const kept = async () => (await reloop.bucket.list({ prefix: `preproduction/chats/${id}` })).objects.length;
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [id] } });
    expect(await kept()).toBe(1);
    const trashKey = `preproduction/trash/${id}.json`;
    const trashed = await (await reloop.bucket.get(trashKey))!.json<object>();
    await reloop.bucket.put(trashKey, JSON.stringify({ ...trashed, borrado: Date.now() / 1000 - 8 * 86400 }));
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: ["20200101-000000"] } });
    expect(await kept()).toBe(0);
  });

  it("refuses an incomplete message without writing it", async () => {
    const saved = await conversation(FIRST);
    for (const message of [
      { id: "cccccccccccc", text: " ", provider: "claude" },
      { id: "cccccccccccc", text: "Hola" },
      { id: "../otro", text: "Hola", provider: "claude" },
      { id: "cccccccccccc", text: "Hola", provider: "otro" },
      { id: "cccccccccccc", text: "x".repeat(4001), provider: "claude" },
      { id: "cccccccccccc", text: "Hola", provider: "claude", quote: "x".repeat(601) },
    ])
      expect((await post(FIRST, "", message))[0]).toBe(400);
    expect(await conversation(FIRST)).toEqual(saved);
    expect(await say("20200101-000000", "cccccccccccc", "Hola")).toEqual(MISSING);
  });

  it("goes to the listener as one job, with nothing left once it is answered or taken back", async () => {
    await reloop.json("PUT", "/api/watch", { json: { enabled: true } });
    const listen = async (since: number) =>
      (await reloop.request("GET", `/api/watch/listen?since=${since}&claude=ready`)).text();
    const since = Date.now() - 1;
    await say(FIRST, "aaaaaaaaaaac", "¿Lo acorto?");
    await say(SECOND, "bbbbbbbbbbbc", "¿Lo alargo?");
    const jobs = await listen(since);
    expect(jobs.match(/- Conversar guiones:/g)).toHaveLength(1);
    expect(jobs).toContain("- Conversar guiones: 2 guiones");
    expect(jobs).toContain("preproduction.py pending-chats");
    await post(FIRST, "/cancel");
    await post(SECOND, "/reply", { answers: "bbbbbbbbbbbc", message: "No hace falta." });
    expect((await listen(since)).startsWith("wait ")).toBe(true);
  });

  it("only answers on the computer", async () => {
    const online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
    try {
      expect((await online.json("GET", chatOf(FIRST)))[0]).toBe(404);
      expect((await online.json("GET", "/api/preproduction/chats"))[0]).toBe(404);
    } finally {
      await online.stop();
    }
  });
});
