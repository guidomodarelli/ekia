// @vitest-environment node
/** Asking for a change of the selected words: Faro's answer is a proposal of those words, and nothing else can change. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { aroundOf, readWords, versionStamp } from "../../web/src/comun/document-selection.ts";
import type { Candidate, DocumentHistory } from "../../web/src/comun/revisions.ts";
import type { Bindings } from "../../web/src/server/env.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { answerWithProposal } from "../../web/src/server/storage/proposal-answers.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(() => reloop.stop());

const asClaude = { headers: { "x-reloop-author": "claude" } };
const LOST = "Ese fragmento cambió o ya no está. Volvé a seleccionarlo en el texto y mandalo de nuevo.";
let count = 0;

async function ok<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const lines = (...texts: string[]) => texts.map((texto) => ({ texto }));
async function newScript(...texts: string[]): Promise<Script> {
  const id = `20261229-12${String(count++).padStart(4, "0")}`;
  const json = { titulo: "Dos planillas", ganchos: [{ dice: "¿Cuál es la última?" }], partes: lines(...texts) };
  await ok("PUT", `/api/preproduction/scripts/${id}`, json, asClaude);
  return ok("GET", `/api/preproduction/scripts/${id}`);
}
const read = (id: string) => ok<Script>("GET", `/api/preproduction/scripts/${id}`);
const edit = (id: string, json: object) => ok("POST", `/api/preproduction/scripts/${id}`, json);
const historyOf = (kind: string, id: string) => ok<DocumentHistory>("GET", `/api/history/${kind}/${id}`);
const chatOf = (id: string) => `/api/preproduction/scripts/${id}/chat`;
/** A message about «la hora» in «Compará la hora y el nombre.». */
const about = (script: Script, id: string, extra: object = {}) => ({
  id,
  text: "Acortalo",
  provider: "claude",
  quote: "la hora",
  place: {
    field: "body-2",
    before: "Compará",
    after: "yelnombre.",
    version: versionStamp("scripts", script),
    alone: true,
    ...extra,
  },
});
const reply = (id: string, message: string, json: object) =>
  reloop.json<{ messages: ChatMessage[]; error?: string }>("POST", `${chatOf(id)}/reply`, {
    json: { answers: message, message: "Te dejo el cambio.", ...json },
    ...asClaude,
  });
const TEXTS = ["Abrí las dos planillas.", "Compará la hora y el nombre."];

describe("a change of the selected words of a script", () => {
  it("is a proposal of only those words, that the person accepts", async () => {
    const script = await newScript(...TEXTS);
    const [sent] = (await ok<{ messages: ChatMessage[] }>("POST", chatOf(script.id), about(script, "aaaaaaaaaa01")))
      .messages;
    expect(sent).toMatchObject({ quote: "la hora", place: { field: "body-2", name: "Línea 2" } });
    const [status, { messages }] = await reply(script.id, "aaaaaaaaaa01", {
      replace: [{ message: "aaaaaaaaaa01", text: "el horario" }],
    });
    expect(status).toBe(200);
    expect(await read(script.id)).toEqual(script);

    const proposal = messages.at(-1)!.proposal!;
    const path = `/api/history/scripts/${script.id}`;
    const candidate = await ok<Candidate>("GET", `${path}/candidates/${proposal}`);
    expect(candidate.content.partes).toMatchObject(lines(TEXTS[0]!, "Compará el horario y el nombre."));
    expect(candidate.content.ganchos).toMatchObject([{ dice: "¿Cuál es la última?" }]);

    const history = await historyOf("scripts", script.id);
    await ok("POST", `${path}/apply`, {
      expected: history.version,
      source: { candidate: proposal },
      request: "bbbbbbbbbb01",
    });
    expect((await read(script.id)).partes).toMatchObject(lines(TEXTS[0]!, "Compará el horario y el nombre."));
    expect((await historyOf("scripts", script.id)).candidates).toEqual([]);
  });

  it("joins the changes of several messages in one proposal", async () => {
    const script = await newScript(...TEXTS);
    await ok("POST", chatOf(script.id), about(script, "aaaaaaaaaa02"));
    await ok("POST", chatOf(script.id), {
      ...about(script, "aaaaaaaaaa03", { before: "Comparálahoray", after: "." }),
      quote: "el nombre",
    });
    const replace = [
      { message: "aaaaaaaaaa02", text: "la fecha exacta" },
      { message: "aaaaaaaaaa03", text: "el título" },
    ];
    const [, { messages }] = await reply(script.id, "aaaaaaaaaa03", { replace });
    const { content } = await ok<Candidate>(
      "GET",
      `/api/history/scripts/${script.id}/candidates/${messages.at(-1)!.proposal}`,
    );
    expect(content.partes).toMatchObject(lines(TEXTS[0]!, "Compará la fecha exacta y el título."));
  });

  it("asks to select again when the words went away, before and after sending", async () => {
    const script = await newScript(...TEXTS);
    await ok("POST", chatOf(script.id), about(script, "aaaaaaaaaa04"));
    // «la hora» is still in the script, in another phrase
    await edit(script.id, { partes: ["Mirá la hora.", "Compará el nombre."] });

    const [late, failure] = await reply(script.id, "aaaaaaaaaa04", {
      replace: [{ message: "aaaaaaaaaa04", text: "el horario" }],
    });
    expect([late, failure.error]).toEqual([
      409,
      "El fragmento cambió mientras lo preparabas. Contestá sin reemplazo y pedile que lo vuelva a elegir.",
    ]);
    expect(await reloop.json("POST", chatOf(script.id), { json: about(script, "aaaaaaaaaa05") })).toEqual([
      409,
      { error: LOST },
    ]);
    const { messages } = await ok<{ messages: ChatMessage[] }>("GET", chatOf(script.id));
    expect(messages.map(({ id }) => id)).toEqual(["aaaaaaaaaa04"]);
    expect((await historyOf("scripts", script.id)).candidates).toEqual([]);
    expect((await reply(script.id, "aaaaaaaaaa04", {}))[0]).toBe(200);
  });

  it("does not change the equal phrase that is left when the selected one goes away", async () => {
    const script = await newScript("Pará.", "Pará.");
    // whoever sends it says it is the only one: the server looks at the text it has
    const place = { field: "body-2", before: "", after: "" };
    await ok("POST", chatOf(script.id), { ...about(script, "aaaaaaaaaa10", place), quote: "Pará." });
    await edit(script.id, { partes: ["Pará."] });
    const replace = [{ message: "aaaaaaaaaa10", text: "Seguí." }];
    expect((await reply(script.id, "aaaaaaaaaa10", { replace }))[0]).toBe(409);
    expect((await historyOf("scripts", script.id)).candidates).toEqual([]);
  });

  it("asks to select again when the same words are twice in one phrase, with the same ones around", async () => {
    const phrase = "Compará la hora de las dos planillas antes de mandar. ";
    const script = await newScript(TEXTS[0]!, phrase.repeat(4).trim());
    const text = readWords(phrase.repeat(4));
    const around = aroundOf(text, text.indexOf("lahora", readWords(phrase).length + 10), "lahora".length);
    expect(await reloop.json("POST", chatOf(script.id), { json: about(script, "aaaaaaaaaa11", around) })).toEqual([
      409,
      { error: LOST },
    ]);
  });

  it("leaves no proposal of an answer that was not kept", async () => {
    const script = await newScript(...TEXTS);
    await ok("POST", chatOf(script.id), about(script, "aaaaaaaaaa12"));
    const { messages } = await ok<{ messages: ChatMessage[] }>("GET", chatOf(script.id));
    const sent = {
      answers: "aaaaaaaaaa12",
      message: "Listo.",
      replace: [{ message: "aaaaaaaaaa12", text: "el horario" }],
    };
    const live = { kind: "scripts" as const, document: script, at: new Date().toISOString() };
    const write = vi.fn<(proposal: string | undefined) => Promise<never>>(() =>
      Promise.reject(new Error("sin conexión")),
    );
    await expect(
      answerWithProposal({ VIDEOS: reloop.bucket } as Bindings, live, messages, sent, "claude", write),
    ).rejects.toThrow("sin conexión");
    const id = expect.stringMatching(/^[\w-]+$/);
    expect(write, "la propuesta existía cuando falló la escritura").toHaveBeenCalledWith(id);
    const { candidates } = await historyOf("scripts", script.id);
    expect(candidates.filter(({ decision }) => decision?.result !== "discarded")).toEqual([]);
  });

  it("only takes changes that a message asked for", async () => {
    const script = await newScript(...TEXTS);
    await ok("POST", chatOf(script.id), { id: "aaaaaaaaaa06", text: "¿Se entiende?", provider: "claude" });
    for (const replace of [
      [{ message: "aaaaaaaaaa06", text: "Otra" }],
      [{ message: "aaaaaaaaaa01", text: "Otra" }],
      [],
      "Otra",
    ])
      expect((await reply(script.id, "aaaaaaaaaa06", { replace }))[0], `${JSON.stringify(replace)}`).toBe(400);
    await ok("POST", chatOf(script.id), about(script, "aaaaaaaaaa07"));
    const twice = ["el horario", "la fecha"].map((text) => ({ message: "aaaaaaaaaa07", text }));
    expect((await reply(script.id, "aaaaaaaaaa07", { replace: twice }))[0]).toBe(400);
    expect((await reply(script.id, "aaaaaaaaaa07", { replace: [{ message: "aaaaaaaaaa07", text: " " }] }))[0]).toBe(
      400,
    );
    expect((await historyOf("scripts", script.id)).candidates).toEqual([]);
  });

  it("rejects a place that is not one", async () => {
    const script = await newScript(...TEXTS);
    for (const extra of [{ before: 3 }, { after: "x".repeat(41) }, { version: null }, { alone: undefined }])
      expect(
        (await reloop.json("POST", chatOf(script.id), { json: about(script, "aaaaaaaaaa08", extra) }))[0],
        `${JSON.stringify(extra)}`,
      ).toBe(400);
  });
});

describe("a change of the selected words of an idea", () => {
  it("is a proposal and leaves the rest of the idea alone", async () => {
    const idea = await ok<Idea>("POST", "/api/ideas", {
      title: "El vago",
      body: "## Gancho\n\nCome **papas** fritas.",
    });
    const chat = `/api/ideas/${idea.id}`;
    const place = {
      field: "body",
      before: "GanchoCome",
      after: "fritas.",
      version: versionStamp("ideas", idea),
      alone: true,
    };
    const message = { id: "aaaaaaaaaa09", text: "Más concreto", provider: "claude", quote: "papas", place };
    await ok("POST", `${chat}/messages`, message);
    const answer = { answers: message.id, message: "Listo." };
    const [refused] = await reloop.json("POST", `${chat}/reply`, { json: { ...answer, title: "Otro" }, ...asClaude });
    expect(refused).toBe(400);
    const replace = [{ message: message.id, text: "medialunas" }];
    const answered = await ok<Idea>("POST", `${chat}/reply`, { ...answer, replace }, asClaude);
    expect([answered.title, answered.body]).toEqual([idea.title, idea.body]);
    const { content } = await ok<Candidate>(
      "GET",
      `/api/history/ideas/${idea.id}/candidates/${answered.messages.at(-1)!.proposal}`,
    );
    expect(content).toMatchObject({ title: "El vago", body: "## Gancho\n\nCome **medialunas** fritas." });
  });
});
