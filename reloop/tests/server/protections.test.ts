// @vitest-environment node
/** What a person protected stays through rewrites, partial acceptances and restorations until they unlock it. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { versionStamp } from "../../web/src/comun/document-selection.ts";
import { MAX_PROTECTIONS, type Protection } from "../../web/src/comun/protections.ts";
import type { Candidate, DocumentHistory, ProtectedPreview, Revision } from "../../web/src/comun/revisions.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(() => reloop.stop());

type Failure = { error: string; protections?: Protection[] };
const asClaude = { headers: { "x-reloop-author": "claude" } };
const OPENING = "¿Cuál es la última?";
const BODY = ["Abrí las dos planillas.", "Compará la hora, el nombre y el tamaño.", "Borrá la vieja."];
let count = 0;

async function ok<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const lines = (texts: readonly string[]) => texts.map((texto) => ({ texto }));
const draftOf = (changes: object = {}) => ({
  titulo: "Dos planillas",
  ganchos: [{ dice: OPENING }],
  partes: lines(BODY),
  cierre: "¿Cómo las distinguís?",
  ...changes,
});
const scriptPath = (id: string) => `/api/preproduction/scripts/${id}`;
const pathOf = (id: string, kind = "scripts") => `/api/history/${kind}/${id}`;
const read = (id: string) => ok<Script>("GET", scriptPath(id));
const historyOf = (id: string, kind?: string) => ok<DocumentHistory>("GET", pathOf(id, kind));
async function newScript(): Promise<string> {
  const id = `20261229-13${String(count++).padStart(4, "0")}`;
  await ok("PUT", scriptPath(id), draftOf(), asClaude);
  return id;
}
const newId = () => `cccccccc${String(count++).padStart(4, "0")}`;
async function protect(id: string, sent: object, kind?: string): Promise<Protection> {
  const { protections } = await ok<{ protections: Protection[] }>("POST", `${pathOf(id, kind)}/protections`, {
    id: newId(),
    ...sent,
  });
  return protections.at(-1)!;
}
const opening = { mode: "words", field: "hook-1", quote: OPENING };
const benefit = {
  mode: "meaning",
  field: "body-2",
  quote: "la hora, el nombre y el tamaño",
  condition: "Las tres señales",
};
const propose = (id: string, json: object, options: object = {}) =>
  reloop.json<Candidate & Failure>("POST", `${pathOf(id)}/candidates`, { json, ...options });
const over = (line: number) => ({ list: "lines", from: line, place: { over: line } });
async function preview(id: string, source: object, picks?: object[]): Promise<ProtectedPreview> {
  const { version } = await historyOf(id);
  const request = { request: "000000000000", expected: version, source, preview: true, ...(picks ? { picks } : {}) };
  return ok("POST", `${pathOf(id)}/apply`, request);
}
async function apply(id: string, source: object, extra: object = {}, options: object = {}) {
  const { version } = await historyOf(id);
  return reloop.json<{ revision: Revision } & Failure>("POST", `${pathOf(id)}/apply`, {
    json: { request: newId(), expected: version, source, ...extra },
    ...options,
  });
}
async function ask(id: string, text = "Acortá el desarrollo"): Promise<string> {
  const message = newId();
  await ok("POST", `${scriptPath(id)}/chat`, { id: message, text, provider: "claude" });
  return message;
}

describe("protecting a part of a document", () => {
  it("keeps the exact words or a condition, says it with the history and does not make a version", async () => {
    const id = await newScript();
    const before = await historyOf(id);
    const words = await protect(id, opening);
    const meaning = await protect(id, benefit);
    expect(words).toMatchObject({ mode: "words", part: "hook", quote: OPENING });
    expect(meaning).toMatchObject({ mode: "meaning", part: "body", condition: "Las tres señales" });
    const after = await historyOf(id);
    expect(after.protections).toEqual([words, meaning]);
    expect({ ...after, protections: [] }).toEqual(before);
    // the same again is the one that is there
    await protect(id, opening);
    expect((await historyOf(id)).protections).toHaveLength(2);
  });

  it.each([
    ["words that are not there", { ...opening, quote: "Otra pregunta" }, 409],
    ["words of another part", { ...opening, field: "body-1" }, 409],
    ["a part that is not there", { ...opening, field: "body-9" }, 409],
    ["an empty condition", { ...benefit, condition: "  " }, 400],
    ["a condition that is too long", { ...benefit, condition: "a".repeat(201) }, 400],
    ["another kind", { ...opening, mode: "nada" }, 400],
  ])("refuses %s", async (_name, sent, expected) => {
    const id = await newScript();
    const [status] = await reloop.json("POST", `${pathOf(id)}/protections`, { json: { id: newId(), ...sent } });
    expect(status).toBe(expected);
    expect((await historyOf(id)).protections).toEqual([]);
  });

  it("only the person takes it off, and it goes away with the document", async () => {
    const id = await newScript();
    const { id: protection } = await protect(id, opening);
    const path = `${pathOf(id)}/protections/${protection}`;
    expect((await reloop.json("DELETE", path, asClaude))[0]).toBe(403);
    expect((await historyOf(id)).protections).toHaveLength(1);
    expect(await ok("DELETE", path)).toEqual({ protections: [] });
    expect((await reloop.json("DELETE", path))[0]).toBe(404);
  });

  it("two protections at once are both kept", async () => {
    const id = await newScript();
    await Promise.all([
      protect(id, opening),
      protect(id, benefit),
      protect(id, { ...opening, field: "closing", quote: "¿Cómo" }),
    ]);
    expect((await historyOf(id)).protections).toHaveLength(3);
  });
});

describe("a rewrite over what is protected", () => {
  it("shortening the body keeps the opening word by word and says how the benefit is still there", async () => {
    const id = await newScript();
    await protect(id, opening);
    const { id: meaning } = await protect(id, benefit);
    const shorter = lines(["Compará hora, nombre y tamaño."]);
    // the protected opening cannot be touched on the way
    const [locked, refusal] = await propose(id, { ganchos: [{ dice: "¿Cuál va?" }], partes: shorter });
    expect(locked).toBe(423);
    expect(refusal.error).toContain(OPENING);
    const kept = "Nombra las tres en una frase.";
    const [status, candidate] = await propose(id, { partes: shorter, keeps: { [meaning]: kept } });
    expect({ status, keeps: candidate.keeps }).toEqual({ status: 200, keeps: { [meaning]: kept } });
    const shown = await preview(id, { candidate: candidate.id });
    expect(shown.broken).toEqual([]);
    expect(shown.meanings).toMatchObject([{ protection: { id: meaning }, kept }]);
    expect((await apply(id, { candidate: candidate.id }))[0]).toBe(200);
    const script = await read(id);
    expect(script.ganchos[0].dice).toBe(OPENING);
    expect(script.partes).toMatchObject(shorter);
    expect((await historyOf(id)).protections).toHaveLength(2);
  });

  it("an answer of Faro has to say what happens with each condition, and a refused one leaves nothing", async () => {
    const id = await newScript();
    const { id: meaning } = await protect(id, benefit);
    const script = await read(id);
    const message = newId();
    await ok("POST", `${scriptPath(id)}/chat`, {
      id: message,
      text: "Acortalo",
      provider: "claude",
      quote: "la hora",
      place: {
        field: "body-2",
        before: "Compará",
        after: ",elnombreyeltamaño.",
        version: versionStamp("scripts", script),
        alone: true,
      },
    });
    const before = await historyOf(id);
    const answer = (extra: object) =>
      reloop.json<{ messages: ChatMessage[] } & Failure>("POST", `${scriptPath(id)}/chat/reply`, {
        json: { answers: message, message: "Va.", replace: [{ message, text: "el horario" }], ...extra },
        ...asClaude,
      });
    const [silent, refusal] = await answer({});
    expect(silent).toBe(400);
    expect(refusal.error).toContain(meaning);
    expect(await historyOf(id)).toEqual(before);
    const [status, { messages }] = await answer({ keeps: { [meaning]: "Siguen las tres." } });
    expect(status).toBe(200);
    const { proposal } = messages.at(-1)!;
    expect((await preview(id, { candidate: proposal })).meanings).toMatchObject([{ kept: "Siguen las tres." }]);
  });

  it("a request that contradicts it is a separate proposal, and only goes in when the person unlocks it", async () => {
    const id = await newScript();
    const words = await protect(id, opening);
    const meaning = await protect(id, benefit);
    const [status, candidate] = await propose(id, {
      ganchos: [{ dice: "¿Cuál va?" }],
      partes: lines(["Mirá la hora."]),
      breaks: [words.id, meaning.id],
    });
    expect(status).toBe(200);
    const source = { candidate: candidate.id };
    expect((await preview(id, source)).broken).toEqual([words, meaning]);
    const original = await read(id);
    const [locked, refusal] = await apply(id, source, { unlock: [words.id] });
    expect({ locked, protections: refusal.protections }).toEqual({ locked: 423, protections: [meaning] });
    expect(await read(id)).toEqual(original);
    // Faro cannot unlock on its own
    expect((await apply(id, source, { unlock: [words.id, meaning.id] }, asClaude))[0]).toBe(403);
    expect((await apply(id, source, { unlock: [words.id, meaning.id] }))[0]).toBe(200);
    expect((await read(id)).ganchos[0].dice).toBe("¿Cuál va?");
    expect((await historyOf(id)).protections).toEqual([]);
  });

  it("accepting only the parts that respect it needs nothing", async () => {
    const id = await newScript();
    const words = await protect(id, opening);
    const [, candidate] = await propose(id, {
      ganchos: [{ dice: "¿Cuál va?" }],
      partes: lines([...BODY.slice(0, 2), "Guardá la nueva."]),
      breaks: [words.id],
    });
    const picks = [{ list: "lines", from: 2, place: { over: 2 } }];
    const source = { candidate: candidate.id };
    const whole = await preview(id, source);
    expect(whole.broken).toEqual([words]);
    const { broken, content } = await preview(id, source, picks);
    expect({ broken, hook: (content.ganchos as { dice: string }[])[0]!.dice }).toEqual({ broken: [], hook: OPENING });
    expect((await apply(id, source, { picks }))[0]).toBe(200);
    expect((await historyOf(id)).protections).toEqual([words]);
  });

  it("a meaning the proposal breaks is not broken while the phrase that breaks it stays out", async () => {
    const id = await newScript();
    const meaning = await protect(id, benefit);
    const [, rewritten] = await propose(id, {
      ganchos: [{ dice: "¿Cuál va?" }],
      partes: lines([BODY[0]!, "Mirá la hora.", "Guardá la nueva."]),
      breaks: [meaning.id],
    });
    const source = { candidate: rewritten.id };
    expect((await preview(id, source, [over(1)])).broken).toEqual([meaning]);
    expect((await preview(id, source, [{ list: "openings", from: 0, place: { over: 0 } }])).broken).toEqual([]);
    // the phrase that says it is still there
    const picks = [over(2)];
    expect((await preview(id, source, picks)).broken).toEqual([]);
    // when the proposal keeps the phrase, another one is what breaks it
    const [, contradicts] = await propose(id, {
      partes: lines([BODY[0]!, BODY[1]!, "Con la hora alcanza."]),
      breaks: [meaning.id],
    });
    expect((await preview(id, { candidate: contradicts.id }, picks)).broken).toEqual([meaning]);
    // and not while only another part goes in
    const [, elsewhere] = await propose(id, {
      ganchos: [{ dice: "¿Cuál va?" }],
      partes: lines([BODY[0]!, BODY[1]!, "Con la hora alcanza."]),
      breaks: [meaning.id],
    });
    const onlyOpening = [{ list: "openings", from: 0, place: { over: 0 } }];
    expect((await preview(id, { candidate: elsewhere.id }, onlyOpening)).broken).toEqual([]);
    expect((await apply(id, source, { picks }))[0]).toBe(200);
    expect((await historyOf(id)).protections).toEqual([meaning]);
  });

  it.each([
    ["15", "Ahorrás 15 minutos.", "Ahorrás 150 minutos."],
    ["no", "Eso no sirve.", "Eso nos sirve."],
  ])("«%s» is lost when it grows into another word or figure", async (quote, said, grown) => {
    const id = await newScript();
    await ok("POST", scriptPath(id), { partes: [said] });
    const words = await protect(id, { mode: "words", field: "body-1", quote });
    const change = { partes: lines([grown]) };
    expect((await propose(id, change))[0]).toBe(423);
    const [, candidate] = await propose(id, { ...change, breaks: [words.id] });
    expect((await preview(id, { candidate: candidate.id })).broken).toEqual([words]);
    expect((await apply(id, { candidate: candidate.id }))[0]).toBe(423);
    const whole = { json: draftOf({ partes: lines([grown]) }), ...asClaude };
    expect((await reloop.json("PUT", scriptPath(id), whole))[0]).toBe(423);
    expect((await read(id)).partes[0]!.texto).toBe(said);
  });

  it("only takes whole words, and up to thirty protections", async () => {
    const id = await newScript();
    const add = (quote: string) =>
      reloop.json<Failure>("POST", `${pathOf(id)}/protections`, {
        json: { id: newId(), mode: "meaning", field: "body-1", quote, condition: `Condición ${count}` },
      });
    expect(await add("planill")).toMatchObject([400, { error: "Elegí palabras enteras para protegerlas." }]);
    for (let index = 0; index < MAX_PROTECTIONS; index++) expect((await add("planillas"))[0]).toBe(200);
    expect((await add("planillas"))[0]).toBe(409);
    expect((await historyOf(id)).protections).toHaveLength(MAX_PROTECTIONS);
  });

  it("a whole save of Claude cannot replace the words, and the person goes on writing freely", async () => {
    const id = await newScript();
    await protect(id, opening);
    const original = await read(id);
    const replace = (changes: object) =>
      reloop.json<Script & Failure>("PUT", scriptPath(id), { json: draftOf(changes), ...asClaude });
    const [status, refusal] = await replace({ ganchos: [{ dice: "¿Cuál va?" }] });
    expect(status).toBe(423);
    expect(refusal.error).toContain(OPENING);
    expect(await read(id)).toEqual(original);
    // the same words with a key word marked, and as another opening, are still the same words
    expect(
      (await replace({ ganchos: [{ dice: "Otra" }], variantes: [{ dice: "¿Cuál es la <em>última</em>?" }] }))[0],
    ).toBe(200);
    await ok("POST", scriptPath(id), { variantes: [] });
    expect((await read(id)).variantes).toEqual([]);
    // what the person took out is not lost again
    expect((await replace({ ganchos: [{ dice: "Una más" }] }))[0]).toBe(200);
  });
});

describe("going back over what is protected", () => {
  it("an older version without the words asks to unlock them first", async () => {
    const id = await newScript();
    await ok("POST", pathOf(id));
    const [, first] = await reloop.json<Script>("GET", scriptPath(id));
    await ok("POST", scriptPath(id), { cierre: "Contame cuál era." });
    await ok("POST", pathOf(id));
    const words = await protect(id, { mode: "words", field: "closing", quote: "Contame cuál era." });
    expect((await preview(id, { revision: 1 })).broken).toEqual([words]);
    expect((await apply(id, { revision: 1 }))[0]).toBe(423);
    expect((await read(id)).cierre).toBe("Contame cuál era.");
    expect((await apply(id, { revision: 1 }, { unlock: [words.id] }))[0]).toBe(200);
    expect((await read(id)).cierre).toBe(first.cierre);
  });
});

describe("an idea", () => {
  it("keeps its protected words when Claude edits or joins it", async () => {
    const idea = await ok<Idea>(
      "POST",
      "/api/ideas",
      { title: "Dos planillas", body: "## Remate\n\nEl vago come papas.", tags: ["humor"] },
      asClaude,
    );
    const words = await protect(idea.id, { mode: "words", field: "body", quote: "El vago come papas." }, "ideas");
    const path = `/api/ideas/${idea.id}`;
    const edit = (json: object) => reloop.json<Idea & Failure>("PATCH", path, { json, ...asClaude });
    expect((await edit({ body: "## Remate\n\nEl vago duerme." }))[0]).toBe(423);
    const joined = { said: "que duerma", note: "Ahora duerme", body: "El vago duerme." };
    expect((await reloop.json("POST", `${path}/merge`, { json: joined, ...asClaude }))[0]).toBe(423);
    expect((await edit({ body: "- El vago come papas.\n- Y duerme." }))[0]).toBe(200);
    expect((await historyOf(idea.id, "ideas")).protections).toEqual([words]);
    // a deleted idea forgets it
    await ok("DELETE", path);
    expect((await reloop.bucket.list({ prefix: "history/protections/ideas/" })).objects).toEqual([]);
  });

  it("talking about it does not touch what is protected", async () => {
    const id = await newScript();
    await protect(id, opening);
    const message = await ask(id, "¿Qué te parece?");
    const json = { answers: message, message: "Está bien." };
    expect((await reloop.json("POST", `${scriptPath(id)}/chat/reply`, { json, ...asClaude }))[0]).toBe(200);
  });
});
