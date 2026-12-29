// @vitest-environment node
/** Several takes on one request: each keeps its number, a new one joins them, and parts of some make another. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { versionStamp } from "../../web/src/comun/document-selection.ts";
import type { Candidate, DocumentHistory } from "../../web/src/comun/revisions.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(() => reloop.stop());

const asClaude = { headers: { "x-reloop-author": "claude" } };
let count = 0;
const newId = () => `cccccccc${String(count++).padStart(4, "0")}`;

async function ok<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const lines = (...texts: string[]) => texts.map((texto) => ({ texto }));
const FIRST = "Abrí las dos planillas.";
const LAST = "Quedate con la más nueva.";
const historyOf = (id: string) => ok<DocumentHistory>("GET", `/api/history/scripts/${id}`);
const read = (id: string) => ok<Script>("GET", `/api/preproduction/scripts/${id}`);
const send = (id: string, extra: object = {}) => {
  const message = newId();
  const json = { id: message, text: "Dame opciones", provider: "claude", ...extra };
  return ok("POST", `/api/preproduction/scripts/${id}/chat`, json).then(() => message);
};
const reply = (id: string, answers: string, json: object) =>
  reloop.json<{ messages: ChatMessage[]; error?: string }>("POST", `/api/preproduction/scripts/${id}/chat/reply`, {
    json: { answers, message: "Te dejo opciones.", ...json },
    ...asClaude,
  });

const SCRIPT = { titulo: "Dos planillas", ganchos: [{ dice: "¿Cuál es la última?" }], partes: lines(FIRST, LAST) };
const TAKES = [
  { approach: "Directo al dato", partes: lines("Mirá la fecha.", LAST) },
  { approach: "Desde el error", partes: lines("Se mandó la vieja.", LAST) },
  { approach: "Con una pregunta", partes: lines(FIRST, "¿Cuál manda?") },
  { approach: "Con el final antes", partes: lines(FIRST, "Mandá la última.") },
];

/** A script with four options over V1. */
async function withOptions() {
  const id = `20261229-13${String(count++).padStart(4, "0")}`;
  await ok("PUT", `/api/preproduction/scripts/${id}`, SCRIPT, asClaude);
  const version = versionStamp("scripts", await read(id));
  const [status, { messages }] = await reply(id, await send(id), { version, alternatives: TAKES });
  expect(status).toBe(200);
  const { candidates } = await historyOf(id);
  return { id, path: `/api/history/scripts/${id}`, candidates, proposal: messages.at(-1)!.proposal!, version };
}
const texts = (content: Candidate["content"]) => (content.partes as { texto: string }[]).map(({ texto }) => texto);

describe("the options of a request", () => {
  it("are numbered in the order they were written, over one version, and change nothing", async () => {
    const { id, candidates, proposal } = await withOptions();
    expect(candidates.map(({ number, of, option }) => [number, of, option!.approach])).toEqual(
      TAKES.map(({ approach }, index) => [index + 1, 4, approach]),
    );
    expect(new Set(candidates.map(({ option }) => option!.set))).toEqual(new Set([proposal]));
    const { revisions, draft } = await historyOf(id);
    expect([revisions.length, draft, (await read(id)).partes]).toMatchObject([1, null, lines(FIRST, LAST)]);
  });

  it("keep their numbers when one is discarded", async () => {
    const { id, path, candidates } = await withOptions();
    await ok("DELETE", `${path}/candidates/${candidates[1]!.id}`);
    expect((await historyOf(id)).candidates.map(({ number, of }) => [number, of])).toEqual([
      [1, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it("get another take without touching the favorites or making a version, also over a text that changed", async () => {
    const { id, path, candidates } = await withOptions();
    const favorite = candidates[1]!.id;
    await ok("PUT", `${path}/candidates/${favorite}/favorite`, { favorite: true });
    const before = await ok<Candidate>("GET", `${path}/candidates/${favorite}`);
    await ok("POST", `/api/preproduction/scripts/${id}`, { partes: ["Lo que escribí yo.", LAST] });

    const asked = await send(id, { variantOf: favorite });
    const another = { approach: "Desde el error, más corto", partes: lines("Era la vieja.", LAST) };
    expect((await reply(id, asked, { alternatives: [another] }))[0]).toBe(200);

    const history = await historyOf(id);
    expect(history.candidates.map(({ number, of, base }) => [number, of, base])).toEqual(
      [1, 2, 3, 4, 5].map((number) => [number, 5, 1]),
    );
    expect(history.candidates.filter((one) => one.favorite).map((one) => one.id)).toEqual([favorite]);
    expect(await ok<Candidate>("GET", `${path}/candidates/${favorite}`)).toEqual(before);
    expect([history.revisions.length, (await read(id)).partes]).toMatchObject([1, lines("Lo que escribí yo.", LAST)]);

    await ok("PUT", `${path}/candidates/${favorite}/favorite`, { favorite: false });
    expect((await historyOf(id)).candidates.some((one) => one.favorite)).toBe(false);
  });

  it("join in a new one the start of the second and the end of the fourth, and leave the rest as it was", async () => {
    const { id, path, candidates } = await withOptions();
    const request = {
      id: newId(),
      parts: [
        { candidate: candidates[1]!.id, picks: [{ list: "lines", from: 0, place: { over: 0 } }] },
        { candidate: candidates[3]!.id, picks: [{ list: "lines", from: 1, place: { over: 1 } }] },
      ],
    };
    const combined = await ok<Candidate>("POST", `${path}/candidates/combine`, request);
    expect([texts(combined.content), combined.base, combined.author]).toEqual([
      ["Se mandó la vieja.", "Mandá la última."],
      1,
      "person",
    ]);
    expect(combined).toMatchObject({
      origins: request.parts.map((part, index) => ({ ...part, number: index === 0 ? 2 : 4 })),
    });
    // sent again after a lost answer, it is the same one
    expect(await ok<Candidate>("POST", `${path}/candidates/combine`, request)).toEqual(combined);

    const history = await historyOf(id);
    expect(history.candidates.at(-1)).toMatchObject({
      number: 5,
      of: 5,
      option: { approach: "Combinación de la 2 y la 4" },
    });
    expect([history.revisions.length, (await read(id)).partes]).toMatchObject([1, lines(FIRST, LAST)]);

    // going back is leaving it: the original is still the open text, and the parts are there to choose again
    await ok("DELETE", `${path}/candidates/${combined.id}`);
    expect((await historyOf(id)).candidates.map(({ number }) => number)).toEqual([1, 2, 3, 4]);
  });

  it("do not join two changes over the same phrase, a decided one or some of another version", async () => {
    const { path, candidates } = await withOptions();
    const other = await withOptions();
    const combine = (...parts: [string, number][]) =>
      reloop.json<{ error: string }>("POST", `${path}/candidates/combine`, {
        json: {
          id: newId(),
          parts: parts.map(([candidate, line]) => ({
            candidate,
            picks: [{ list: "lines", from: line, place: { over: line } }],
          })),
        },
      });
    const [first, second, third] = candidates.map((one) => one.id) as [string, string, string];
    expect(await combine([first, 0], [second, 0])).toMatchObject([
      400,
      { error: "Elegiste dos cambios sobre la misma frase o una que ya no está." },
    ]);
    expect(await combine([first, 0], [other.candidates[2]!.id, 1])).toMatchObject([409, {}]);
    await ok("DELETE", `${path}/candidates/${third}`);
    expect(await combine([first, 0], [third, 1])).toMatchObject([
      409,
      { error: "Una de las opciones que elegiste ya se resolvió. Volvé a mirar las que quedan." },
    ]);
    expect((await reloop.json("POST", `${path}/candidates/combine`, { json: { id: newId(), parts: [] } }))[0]).toBe(
      400,
    );
  });

  it("carry to the combination what they break of what is protected", async () => {
    const { path, candidates } = await withOptions();
    const { protections } = await ok<{ protections: { id: string }[] }>("POST", `${path}/protections`, {
      id: newId(),
      mode: "words",
      field: "body-2",
      quote: LAST,
    });
    const combined = await ok<Candidate>("POST", `${path}/candidates/combine`, {
      id: newId(),
      parts: [
        { candidate: candidates[1]!.id, picks: [{ list: "lines", from: 0, place: { over: 0 } }] },
        { candidate: candidates[3]!.id, picks: [{ list: "lines", from: 1, place: { over: 1 } }] },
      ],
    });
    expect(combined.breaks).toEqual([protections[0]!.id]);
    const state = () => ok<DocumentHistory>("GET", path);
    const before = await state();
    const json = { request: newId(), expected: before.version, source: { candidate: combined.id } };
    expect((await reloop.json("POST", path + "/apply", { json }))[0]).toBe(423);
    expect(await state()).toEqual(before);
    await ok("DELETE", path + "/candidates/" + combined.id);
    const next = await ok<Candidate>("POST", path + "/candidates/combine", {
      id: newId(),
      parts: [{ candidate: candidates[1]!.id, picks: [{ list: "lines", from: 0, place: { over: 0 } }] }],
    });
    const apply = { ...json, request: newId(), source: { candidate: next.id } };
    const result = await ok("POST", path + "/apply", apply);
    expect(await ok("POST", path + "/apply", apply)).toMatchObject({ revision: { number: 2 } });
    expect(result).toMatchObject({ revision: { number: 2, content: { partes: TAKES[1]!.partes } } });
    expect((await state()).revisions).toHaveLength(2);
  });
});

describe("an answer with options", () => {
  it.each([
    ["without its approach", { alternatives: [{ partes: lines("Otra.", LAST) }] }, 400],
    ["with too many", { alternatives: Array.from({ length: 6 }, () => TAKES[0]) }, 400],
    ["with two that say the same", { alternatives: [TAKES[0], { ...TAKES[0], approach: "Otro nombre" }] }, 400],
    [
      "with one that changes nothing",
      { alternatives: [TAKES[0], { approach: "Igual", partes: lines(FIRST, LAST) }] },
      400,
    ],
    ["over another text", { alternatives: TAKES, version: "otra" }, 409],
    ["with a single change too", { alternatives: TAKES, replace: [] }, 400],
  ])("%s is refused whole and keeps none", async (_name, json, expected) => {
    const id = `20261229-14${String(count++).padStart(4, "0")}`;
    await ok("PUT", `/api/preproduction/scripts/${id}`, SCRIPT, asClaude);
    const version = versionStamp("scripts", await read(id));
    const [status, { error }] = await reply(id, await send(id), { version, ...json });
    expect([status, typeof error]).toEqual([expected, "string"]);
    const { candidates, revisions } = await historyOf(id);
    expect([candidates, revisions.length]).toEqual([[], 1]);
  });

  it("only changes the selected words", async () => {
    const id = `20261229-14${String(count++).padStart(4, "0")}`;
    await ok("PUT", `/api/preproduction/scripts/${id}`, SCRIPT, asClaude);
    const version = versionStamp("scripts", await read(id));
    const place = { field: "body-1", before: "Abrílas", after: "planillas.", version, alone: true };
    const message = await send(id, { quote: "dos", place });
    const whole = { alternatives: [{ approach: "Entero", partes: lines("Otra cosa.", LAST) }], version };
    expect((await reply(id, message, whole))[0]).toBe(400);
    const words = (text: string) => ({ approach: `Con «${text}»`, replace: [{ message, text }] });
    expect((await reply(id, message, { alternatives: [words("tres"), words("cuatro")] }))[0]).toBe(200);
    const { candidates } = await historyOf(id);
    const second = await ok<Candidate>("GET", `/api/history/scripts/${id}/candidates/${candidates[1]!.id}`);
    expect(texts(second.content)).toEqual(["Abrí las cuatro planillas.", LAST]);
  });

  it("works the same for an idea", async () => {
    const idea = await ok<Idea>("POST", "/api/ideas", {
      title: "Dos planillas",
      body: "Elegir la nueva.",
    });
    const message = newId();
    await ok("POST", `/api/ideas/${idea.id}/messages`, { id: message, text: "Dame dos", provider: "claude" });
    const alternatives = ["Mirar la fecha.", "Mirar el nombre."].map((body) => ({ approach: body, body }));
    const version = versionStamp(
      "ideas",
      (await ok<{ ideas: Idea[] }>("GET", "/api/ideas")).ideas.find((one) => one.id === idea.id)!,
    );
    await ok(
      "POST",
      `/api/ideas/${idea.id}/reply`,
      { answers: message, message: "Van dos.", alternatives, version },
      asClaude,
    );
    const { candidates } = await ok<DocumentHistory>("GET", `/api/history/ideas/${idea.id}`);
    expect(candidates.map(({ number, of }) => [number, of])).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});

describe("explorar desde una versión", () => {
  it("prueba el cuerpo de V1 aunque el comienzo actual ya cambió", async () => {
    const { id, path } = await withOptions();
    await ok("POST", `/api/preproduction/scripts/${id}`, { gancho: "¿Qué cambió ayer?" });
    const before = await read(id);
    const asked = await send(id, { exploreFrom: 1, mode: "explore" });
    const [refused] = await reply(id, asked, { body: "Reemplazo directo" });
    expect(refused).toBe(400);
    const [status, answer] = await reply(id, asked, { alternatives: TAKES.slice(0, 2) });
    expect({ status, answer }).toMatchObject({ status: 200 });
    const first = await ok<Candidate>("GET", path + "/candidates/" + answer.messages.at(-1)!.proposal);
    expect(first).toMatchObject({ base: 1, content: { ganchos: SCRIPT.ganchos, partes: TAKES[0]!.partes } });
    expect(await read(id)).toEqual(before);
    expect((await historyOf(id)).revisions).toHaveLength(1);
  });

  it.each([
    [9, TAKES[0], 409],
    [1, { ...TAKES[0], cierre: "Otro cierre." }, 400],
    [1, { ...TAKES[0], ganchos: [{ dice: "Otra promesa." }] }, 400],
  ] as const)("rechaza una base perdida o extremos ajenos a V%s (%j)", async (exploreFrom, take, expected) => {
    const { id } = await withOptions();
    const before = await historyOf(id);
    const [status] = await reply(id, await send(id, { exploreFrom }), {
      alternatives: [take],
      version: versionStamp("scripts", await read(id)),
    });
    expect(status).toBe(expected);
    expect(await historyOf(id)).toEqual(before);
  });

  it("rechaza dos bases para una misma pregunta", async () => {
    const { id, candidates } = await withOptions();
    const json = { id: newId(), text: "Otra", provider: "claude", variantOf: candidates[0]!.id, exploreFrom: 1 };
    expect((await reloop.json("POST", `/api/preproduction/scripts/${id}/chat`, { json }))[0]).toBe(400);
  });
});
