// @vitest-environment node
/** A comment belongs to some words of a version. Only what goes into the text resolves it, or the person by hand. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import type { LocatedComment } from "../../web/src/comun/document-comments.ts";
import type { Candidate, DocumentHistory, Revision } from "../../web/src/comun/revisions.ts";
import type { ScriptVerdicts } from "../../web/src/comun/script-verdicts.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import { claimCandidate } from "../../web/src/server/storage/candidates.ts";
import { replaceScriptContent, type Script } from "../../web/src/server/storage/preproduction.ts";
import { changeScript } from "../../web/src/server/storage/script-documents.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(() => reloop.stop());

const asClaude = { headers: { "x-reloop-author": "claude" } };
const OPENING = "¿Cuál es la última?";
const BODY = ["Abrí las dos planillas.", "Compará la hora y el nombre.", "Borrá la vieja.", "Avisale al equipo."];
let count = 0;

async function ok<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const lines = (texts: readonly string[]) => texts.map((texto) => ({ texto }));
const scriptPath = (id: string) => `/api/preproduction/scripts/${id}`;
const pathOf = (id: string, kind = "scripts") => `/api/history/${kind}/${id}`;
const read = (id: string) => ok<Script>("GET", scriptPath(id));
const historyOf = (id: string, kind?: string) => ok<DocumentHistory>("GET", pathOf(id, kind));
const commentsOf = async (id: string, kind?: string) => (await historyOf(id, kind)).comments;
const newId = () => `dddddddd${String(count++).padStart(4, "0")}`;
const letters = (text: string) => text.replaceAll(/\s/g, "");

async function newScript(body: readonly string[] = BODY): Promise<string> {
  const id = `20261229-14${String(count++).padStart(4, "0")}`;
  const draft = {
    titulo: "Dos planillas",
    ganchos: [{ dice: OPENING }],
    partes: lines(body),
    cierre: "¿Cómo hacés vos?",
  };
  await ok("PUT", scriptPath(id), draft, asClaude);
  return id;
}
/** The words chosen in a text, as the page sends them. */
async function chosen(id: string, field: string, text: string, quote: string, alone = true) {
  const from = letters(text).indexOf(letters(quote));
  const before = letters(text).slice(Math.max(0, from - 40), from);
  const after = letters(text)
    .slice(from + letters(quote).length)
    .slice(0, 40);
  return { quote, place: { field, before, after, alone, version: String((await read(id)).editado) } };
}
async function comment(id: string, line: number, text: string, quote = BODY[line - 1]!): Promise<string> {
  const sent = { id: newId(), text, ...(await chosen(id, `body-${line}`, BODY[line - 1]!, quote)) };
  await ok("POST", `${pathOf(id)}/comments`, sent);
  return sent.id;
}
async function ask(id: string, comments: readonly string[]): Promise<string> {
  const message = newId();
  await ok("POST", `${scriptPath(id)}/chat`, { id: message, text: "Resolvé estos", provider: "claude", comments });
  return message;
}
type Reply = { messages: ChatMessage[]; error: string };
const answer = (id: string, message: string, extra: object) =>
  reloop.json<Reply>("POST", `${scriptPath(id)}/chat/reply`, {
    json: { answers: message, message: "Va.", ...extra },
    ...asClaude,
  });
type Applied = { revision: Revision; comments: { resolved: number; left: number }; error: string };
async function apply(id: string, source: object, extra: object = {}): Promise<Applied> {
  const { version } = await historyOf(id);
  return ok("POST", `${pathOf(id)}/apply`, { request: newId(), expected: version, source, ...extra });
}
const over = (line: number) => ({ list: "lines", from: line, place: { over: line } });
const byId = (comments: readonly LocatedComment[], id: string) => comments.find((one) => one.id === id)!;

describe("a comment about some words", () => {
  it("keeps its version, its author and its replies apart from the text", async () => {
    const id = await newScript();
    const before = await read(id);
    const first = await comment(id, 2, "¿Y si no coinciden?", "la hora");
    const own = { id: newId(), text: "Falta una prueba.", ...(await chosen(id, "hook-1", OPENING, "última")) };
    await ok("POST", `${pathOf(id)}/comments`, own, asClaude);
    await ok("POST", `${pathOf(id)}/comments/${first}/replies`, { id: newId(), text: "Lo miro." }, asClaude);
    const [mine, claude] = await commentsOf(id);
    expect(mine).toMatchObject({ author: "person", revision: 1, quote: "la hora", field: "body-2", overlaps: [] });
    expect(mine!.replies).toMatchObject([{ author: "claude", text: "Lo miro." }]);
    expect(claude).toMatchObject({ author: "claude", field: "hook-1" });
    expect(await read(id)).toMatchObject({ partes: before.partes, ganchos: before.ganchos });
    // the same one sent twice stays once, also when its words changed before the retry
    await ok("POST", scriptPath(id), { gancho: "¿Cuál de las dos sirve?" });
    await ok("POST", `${pathOf(id)}/comments`, own, asClaude);
    expect(await commentsOf(id)).toHaveLength(2);
  });

  it("stops at two hundred per document, and a retry of one of them still answers", async () => {
    const id = await newScript();
    const place = await chosen(id, "body-1", BODY[0]!, "planillas");
    const send = (commentId: string) =>
      reloop.json("POST", `${pathOf(id)}/comments`, { json: { id: commentId, text: "Hola", ...place } });
    const ids = Array.from({ length: 200 }, newId);
    for (const one of ids) await send(one);
    expect(await commentsOf(id)).toHaveLength(200);
    expect((await send(newId()))[0]).toBe(409);
    expect((await send(ids[0]!))[0]).toBe(200);
    expect(await commentsOf(id)).toHaveLength(200);
  });

  it("is refused without words, without a text, too long or about what is not there", async () => {
    const id = await newScript();
    const place = await chosen(id, "body-1", BODY[0]!, "planillas");
    const send = async (sent: object) =>
      (
        await reloop.json("POST", `${pathOf(id)}/comments`, { json: { id: newId(), text: "Hola", ...place, ...sent } })
      )[0];
    expect(await send({ text: "  " })).toBe(400);
    expect(await send({ text: "a".repeat(2001) })).toBe(400);
    expect(await send({ quote: "" })).toBe(400);
    expect(await send({ id: "../x" })).toBe(400);
    expect(await send({ quote: "carpetas" })).toBe(409);
    expect(await commentsOf(id)).toEqual([]);
    expect((await historyOf(id)).revisions).toHaveLength(1);
  });

  it("follows its words when what is next to them changes, and never goes to another phrase", async () => {
    const id = await newScript();
    const own = await comment(id, 2, "Aclaralo", "la hora");
    const write = (body: readonly string[]) => ok("POST", scriptPath(id), { partes: [...body] });
    await write([BODY[0]!, BODY[1]!.replace("el nombre", "el tamaño de cada una"), BODY[2]!, BODY[3]!]);
    expect(byId(await commentsOf(id), own).field).toBe("body-2");
    // its phrase goes and the next one takes its place, with the same words
    await write([BODY[0]!, "Mirá la hora.", BODY[3]!]);
    expect(byId(await commentsOf(id), own)).toMatchObject({ field: null, revision: 1, quote: "la hora" });
    await write(BODY);
    expect(byId(await commentsOf(id), own).field).toBe("body-2");
  });

  it("is edited, resolved, opened and deleted only by the person", async () => {
    const id = await newScript();
    const own = await comment(id, 1, "Corto");
    const path = `${pathOf(id)}/comments/${own}`;
    for (const [method, json] of [
      ["PUT", { resolved: true }],
      ["PUT", { text: "x" }],
      ["DELETE", undefined],
    ] as const)
      expect((await reloop.json(method, path, { ...(json ? { json } : {}), ...asClaude }))[0]).toBe(403);
    await ok("PUT", path, { text: "Más corto" });
    await ok("PUT", path, { resolved: true });
    expect(byId(await commentsOf(id), own)).toMatchObject({ text: "Más corto", resolved: {} });
    await ok("PUT", path, { resolved: false });
    expect(byId(await commentsOf(id), own).resolved).toBeUndefined();
    expect((await reloop.json("PUT", path, { json: {} }))[0]).toBe(400);
    await ok("DELETE", path);
    expect(await commentsOf(id)).toEqual([]);
    expect((await reloop.json("DELETE", path))[0]).toBe(404);
  });

  it("says which others are about the same words and what is protected there", async () => {
    const id = await newScript();
    const whole = await comment(id, 2, "Más corta");
    const inside = await comment(id, 2, "Más larga", "la hora");
    const apart = await comment(id, 3, "Bien");
    const protection = { id: newId(), mode: "words", field: "body-2", quote: "la hora y el nombre" };
    await ok("POST", `${pathOf(id)}/protections`, protection);
    const all = await commentsOf(id);
    expect(byId(all, whole)).toMatchObject({ overlaps: [inside], protections: [protection.id] });
    expect(byId(all, inside).overlaps).toEqual([whole]);
    expect(byId(all, apart)).toMatchObject({ overlaps: [], protections: [] });
    await ok("PUT", `${pathOf(id)}/comments/${inside}`, { resolved: true });
    expect(byId(await commentsOf(id), whole).overlaps).toEqual([]);
  });
});

/** Five comments: two about the same words, one the assistant leaves and two about other phrases. */
async function batch() {
  const id = await newScript();
  const first = await comment(id, 1, "Decí cuáles");
  const shorter = await comment(id, 2, "Más corta");
  const clearer = await comment(id, 2, "¿Qué hora?", "la hora");
  const third = await comment(id, 3, "¿Segura?");
  const fourth = await comment(id, 4, "Sacalo");
  const all = [first, shorter, clearer, third, fourth];
  const message = await ask(id, all);
  const resolve = [
    { comments: [first], text: "Abrí las planillas de ventas." },
    { comments: [shorter, clearer], text: "Mirá la hora de cambio." },
    { comments: [third], text: "Guardá la vieja aparte." },
  ];
  const leave = [{ comment: fourth, reason: "¿Lo saco entero o lo paso al cierre?" }];
  return { id, first, shorter, clearer, third, fourth, message, resolve, leave };
}
const proposalOf = async (id: string, [status, { messages, error }]: [number, Reply]) => {
  expect({ status, error }).toEqual({ status: 200, error: undefined });
  return ok<Candidate>("GET", `${pathOf(id)}/candidates/${messages.at(-1)!.proposal}`);
};

describe("an answer to a reading", () => {
  const note = { field: "text", quote: BODY[1]!, kind: "error", reason: "La hora no alcanza.", fix: "Sumá la fecha." };
  /** Reads the script and gives the id of what it found in the second line. */
  async function readScript(id: string): Promise<string> {
    const path = `${scriptPath(id)}/verdicts`;
    const { versions } = await ok<ScriptVerdicts>("GET", path);
    await ok("POST", path, {
      fingerprint: "huella-1",
      decision: "blocked",
      score: 6,
      best: 1,
      observations: [{ ...note, at: "B2" }],
      impressions: { 1: { understood: "Hay dos.", expects: "Saber cuál.", leave: "Si tarda." } },
      blind: true,
      missing: [],
      versions: versions.map(({ opening, id: version }) => ({ opening, id: version })),
    });
    return (await ok<ScriptVerdicts>("GET", path)).versions[0]!.verdict!.observations[0]!.id;
  }
  const answered = async (id: string, observation: unknown) => ({
    id: newId(),
    text: "La fecha se ve en la toma.",
    observation,
    ...(await chosen(id, "body-2", BODY[1]!, BODY[1]!)),
  });

  it("stays with what was found, and neither lifts the error nor counts as a reading", async () => {
    const id = await newScript();
    const observation = await readScript(id);
    const before = await ok<ScriptVerdicts>("GET", `${scriptPath(id)}/verdicts`);
    await ok("POST", `${pathOf(id)}/comments`, await answered(id, observation));
    expect(await commentsOf(id)).toMatchObject([{ observation: { id: observation, reason: note.reason } }]);
    expect(await ok("GET", `${scriptPath(id)}/verdicts`)).toEqual(before);
  });

  it.each([
    ["otro tramo", "hook-1", OPENING, "última"],
    ["otras palabras del mismo tramo", "body-2", BODY[1]!, "la hora"],
  ])("rechaza una respuesta sobre %s", async (_case, field, line, quote) => {
    const id = await newScript();
    const observation = await readScript(id);
    const json = { ...(await answered(id, observation)), ...(await chosen(id, field, line, quote)) };
    const [status] = await reloop.json("POST", `${pathOf(id)}/comments`, { json });
    expect(status).toBe(409);
    expect(await commentsOf(id)).toEqual([]);
  });

  it("rechaza una respuesta a una lectura que perdió vigencia aunque la frase siga igual", async () => {
    const id = await newScript();
    const observation = await readScript(id);
    await ok("POST", scriptPath(id), { gancho: "¿Cuál abriste ayer?" });
    const [status] = await reloop.json("POST", `${pathOf(id)}/comments`, { json: await answered(id, observation) });
    expect(status).toBe(409);
    expect(await commentsOf(id)).toEqual([]);
  });

  it("is refused when no reading of that script said it", async () => {
    const id = await newScript();
    const other = await newScript();
    const observation = await readScript(other);
    for (const wrong of [observation, `${observation}9`, "", 7, null]) {
      const [status, { error }] = await reloop.json<{ error: string }>("POST", `${pathOf(id)}/comments`, {
        json: await answered(id, wrong),
      });
      expect({ status, error }).toEqual({ status: 409, error: "Esa observación ya no está. Actualizá la página." });
    }
    expect(await commentsOf(id)).toEqual([]);
  });
});

async function substitutionBatch(body: string[], changes: [line: number, quote: string, text: string][]) {
  const id = await newScript(body);
  const resolve = [];
  const comments: string[] = [];
  for (const [index, quote, text] of changes) {
    const selection = await chosen(
      id,
      `body-${index + 1}`,
      body[index]!,
      quote,
      body.filter((line) => line.includes(quote)).length === 1,
    );
    const sent = { id: newId(), text: "Cambiá el nombre.", ...selection };
    await ok("POST", `${pathOf(id)}/comments`, sent);
    resolve.push({ comments: [sent.id], text });
    comments.push(sent.id);
  }
  const message = await ask(id, comments);
  const proposal = await proposalOf(id, await answer(id, message, { resolve }));
  return { id, comments, proposal };
}

describe("a batch of comments", () => {
  it.each([0, 1, null])("tracks identical lines when picking %s or the whole proposal", async (picked) => {
    const line = "Abrí la planilla.";
    const replacement = "Abrí el archivo.";
    const { id, comments, proposal } = await substitutionBatch(
      [line, line],
      [
        [0, line, replacement],
        [1, line, replacement],
      ],
    );
    const applied = await apply(id, { candidate: proposal.id }, picked === null ? {} : { picks: [over(picked)] });
    expect(applied.comments).toEqual(picked === null ? { resolved: 2, left: 0 } : { resolved: 1, left: 1 });
    const after = await commentsOf(id);
    for (const [index, own] of comments.entries())
      expect(byId(after, own).resolved?.revision).toBe(
        picked === null || picked === index ? applied.revision.number : undefined,
      );
    await apply(id, { revision: 1 }, { picks: [over(picked ?? 0)] });
    const partial = await commentsOf(id);
    expect(byId(partial, comments[0]!).resolved).toBeUndefined();
    expect(byId(partial, comments[1]!).resolved?.revision).toBe(picked === null ? applied.revision.number : undefined);
    await apply(id, { revision: 1 });
    expect((await commentsOf(id)).map((one) => one.resolved)).toEqual([undefined, undefined]);
  });

  it.each([
    { picked: 0, texts: ["archivo", "documento"] },
    { picked: 1, texts: ["archivo", "documento"] },
    { picked: 0, texts: ["archivo", "archivo"] },
    { picked: 1, texts: ["archivo", "archivo"] },
    { picked: 1, texts: ["archivo", "archivo nuevo"] },
  ])("resolves only replacement $picked when two phrases share the quote ($texts)", async ({ picked, texts }) => {
    const body = ["Abrí la planilla.", "Cerrá la planilla."];
    const { id, comments, proposal } = await substitutionBatch(
      body,
      texts.map((text, index) => [index, "planilla", text]),
    );
    const applied = await apply(id, { candidate: proposal.id }, { picks: [over(picked)] });
    expect((await read(id)).partes.map(({ texto }) => texto)).toEqual(
      body.map((line, index) => (index === picked ? line.replace("planilla", texts[index]!) : line)),
    );
    expect(applied.comments).toEqual({ resolved: 1, left: 1 });
    const after = await commentsOf(id);
    expect(byId(after, comments[picked]!).resolved?.revision).toBe(applied.revision.number);
    expect(byId(after, comments[1 - picked]!).resolved).toBeUndefined();
    await apply(id, { revision: 1 });
    expect((await commentsOf(id)).filter(({ resolved }) => resolved)).toEqual([]);
  });

  it("resolves both when two accepted phrases trade their words", async () => {
    const body = ["Abrí la planilla.", "Cerrá el archivo."];
    const { id, proposal } = await substitutionBatch(body, [
      [0, "la planilla", "el archivo"],
      [1, "el archivo", "la planilla"],
    ]);
    expect((await apply(id, { candidate: proposal.id })).comments).toEqual({ resolved: 2, left: 0 });
    await apply(id, { revision: 1 });
    expect((await commentsOf(id)).filter(({ resolved }) => resolved)).toEqual([]);
  });

  it("keeps a repeated substitution with the other edit on its line", async () => {
    const body = ["Abrí la planilla.", "Cerrá la planilla."];
    const { id, comments, proposal } = await substitutionBatch(body, [
      [0, "planilla", "archivo"],
      [1, "planilla", "archivo"],
      [0, "Abrí", "Buscá"],
    ]);
    const applied = await apply(id, { candidate: proposal.id }, { picks: [over(0)] });
    expect(applied.comments).toEqual({ resolved: 2, left: 1 });
    const after = await commentsOf(id);
    expect(byId(after, comments[1]!).resolved).toBeUndefined();
  });

  it("resolves only what goes into the text and leaves the rest open with its reason", async () => {
    const { id, first, shorter, clearer, third, fourth, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    expect(proposal.addresses!.map(({ comments }) => comments)).toEqual([[first], [shorter, clearer], [third]]);
    expect((await commentsOf(id)).filter(({ resolved }) => resolved)).toEqual([]);
    // the third change is rejected
    const { comments, revision } = await apply(id, { candidate: proposal.id }, { picks: [over(0), over(1)] });
    expect(comments).toEqual({ resolved: 3, left: 1 });
    const after = await commentsOf(id);
    for (const done of [first, shorter, clearer])
      expect(byId(after, done).resolved).toMatchObject({ revision: revision.number });
    expect(byId(after, third)).toMatchObject({ field: "body-3" });
    expect(byId(after, third).resolved).toBeUndefined();
    expect(byId(after, fourth).resolved).toBeUndefined();
    expect(byId(after, fourth).replies).toMatchObject([{ author: "claude", text: leave[0]!.reason }]);
    expect((await read(id)).partes.map(({ texto }) => texto)).toEqual([
      resolve[0]!.text,
      resolve[1]!.text,
      BODY[2],
      BODY[3],
    ]);
  });

  it("opens them again when the person goes back, and not when the phrase is written better later", async () => {
    const { id, first, shorter, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    await apply(id, { candidate: proposal.id });
    const [, second] = (await read(id)).partes.map(({ texto }) => texto);
    await ok("POST", scriptPath(id), { partes: ["Abrí las de este mes.", second!, "Otra", BODY[3]!] });
    await ok("POST", pathOf(id));
    expect(byId(await commentsOf(id), first).resolved).toBeDefined();
    await apply(id, { revision: 1 });
    const after = await commentsOf(id);
    expect(byId(after, first).resolved).toBeUndefined();
    expect(byId(after, shorter)).toMatchObject({ field: "body-2" });
    expect(byId(after, shorter).resolved).toBeUndefined();
  });

  it("conserva las resoluciones nuevas al reenviar una restauración anterior", async () => {
    const id = await newScript();
    await ok("POST", scriptPath(id), { gancho: "¿Cuál abriste ayer?" });
    await ok("POST", pathOf(id));
    const { version } = await historyOf(id);
    const request = { request: newId(), expected: version, source: { revision: 1 } };
    const restored = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);

    const own = await comment(id, 1, "Decí cuáles");
    const message = await ask(id, [own]);
    const resolve = [{ comments: [own], text: "Abrí las planillas de ventas." }];
    const proposal = await proposalOf(id, await answer(id, message, { resolve }));
    const accepted = await apply(id, { candidate: proposal.id });
    expect(
      accepted.comments,
      "ERROR: la propuesta no resolvió el comentario. POR QUÉ: la prueba necesita una resolución posterior al guardado restaurado. CÓMO: revisá el flujo de propuestas en routes/history.ts.",
    ).toEqual({ resolved: 1, left: 0 });
    const beforeRetry = await historyOf(id);
    const repeated = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);

    expect(
      repeated.revision,
      "ERROR: el reintento devolvió otra versión. POR QUÉ: la restauración ya estaba confirmada. CÓMO: revisá el comprobante del pedido en routes/history.ts.",
    ).toEqual(restored.revision);
    expect(
      await historyOf(id),
      "ERROR: el reintento cambió el historial o reabrió un comentario posterior. POR QUÉ: reenviar un guardado confirmado debe preservar el trabajo nuevo. CÓMO: revisá settleComments en storage/document-comments.ts.",
    ).toEqual(beforeRetry);
  });

  it("conserva los comentarios reabiertos al reenviar una aceptación anterior", async () => {
    const { id, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    const { version } = await historyOf(id);
    const request = { request: newId(), expected: version, source: { candidate: proposal.id } };
    const accepted = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);
    expect(
      accepted.comments.resolved,
      "ERROR: la propuesta no resolvió el lote. POR QUÉ: Deshacer debe revertir las resoluciones de esa versión. CÓMO: revisá settleComments en storage/document-comments.ts.",
    ).toBe(4);
    await apply(id, { revision: 1 });
    const beforeRetry = await historyOf(id);
    expect(
      beforeRetry.comments.filter(({ resolved }) => resolved),
      "ERROR: quedaron comentarios resueltos tras restaurar el original. POR QUÉ: la restauración retiró sus cambios. CÓMO: revisá el origen de la restauración en routes/history.ts.",
    ).toEqual([]);

    const repeated = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);

    expect(
      repeated.revision,
      "ERROR: el reintento devolvió otra versión. POR QUÉ: la aceptación ya estaba confirmada. CÓMO: revisá el comprobante del pedido en routes/history.ts.",
    ).toEqual(accepted.revision);
    expect(
      await historyOf(id),
      "ERROR: el reenvío volvió a resolver comentarios reabiertos. POR QUÉ: Deshacer recuperó el texto y el estado de sus comentarios. CÓMO: revisá el reintento histórico en routes/history.ts.",
    ).toEqual(beforeRetry);
  });

  it.each([
    { edit: "que conserva el cambio", removed: false },
    { edit: "que retira el cambio", removed: true },
  ])("recupera una aceptación interrumpida después de una edición $edit", async ({ removed }) => {
    const { id, first, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    const { version } = await historyOf(id);
    const request = { request: newId(), expected: version, source: { candidate: proposal.id } };
    await claimCandidate(reloop.bindings, "scripts", id, proposal.id, request.request);
    await changeScript(reloop.bindings, id, (current) => replaceScriptContent(current!, proposal.content), {
      author: "person",
      origin: "proposal",
      draftId: request.request,
      source: { ...request.source, partial: false },
    });
    await ok("POST", scriptPath(id), {
      titulo: "Edición posterior",
      ...(removed ? { partes: [BODY[0]] } : {}),
    });
    const beforeRetry = await historyOf(id);
    expect(
      byId(beforeRetry.comments, first).resolved,
      "ERROR: el comentario ya está resuelto. POR QUÉ: el corte simulado debe dejar pendiente su resolución. CÓMO: revisá la preparación del caso en document-comments.test.ts.",
    ).toBeUndefined();

    const repeated = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);

    expect(
      repeated.revision.number,
      "ERROR: el reenvío devolvió otra versión. POR QUÉ: la aceptación ya figura como V2. CÓMO: revisá la búsqueda por pedido en routes/history.ts.",
    ).toBe(2);
    const afterRetry = await historyOf(id);
    expect(
      afterRetry.revisions,
      "ERROR: cambió el historial al reenviar. POR QUÉ: el pedido debe recuperar V2 sin escribir otra versión. CÓMO: revisá el retorno del reintento en routes/history.ts.",
    ).toEqual(beforeRetry.revisions);
    expect(
      byId(afterRetry.comments, first).resolved?.revision,
      "ERROR: la resolución no coincide con el texto vigente. POR QUÉ: la edición posterior puede conservar o retirar el cambio. CÓMO: revisá la recuperación en storage/document-comments.ts.",
    ).toBe(removed ? undefined : 2);
    expect(
      await read(id),
      "ERROR: cambió la edición posterior. POR QUÉ: recuperar los comentarios de V2 debe conservar el título y las palabras vigentes. CÓMO: revisá el retorno del reintento en routes/history.ts.",
    ).toMatchObject({
      titulo: "Edición posterior",
      partes: expect.arrayContaining([expect.objectContaining({ texto: removed ? BODY[0] : resolve[0]!.text })]),
    });
  });

  it.each([
    { edit: "que conserva la restauración", reinstated: false },
    { edit: "que recupera el cambio", reinstated: true },
  ])("recupera una restauración interrumpida después de una edición $edit", async ({ reinstated }) => {
    const { id, first, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    await apply(id, { candidate: proposal.id });
    const { version } = await historyOf(id);
    const original = await ok<Revision>("GET", `${pathOf(id)}/1`);
    const request = { request: newId(), expected: version, source: { revision: 1 } };
    await changeScript(reloop.bindings, id, (current) => replaceScriptContent(current!, original.content), {
      author: "person",
      origin: "restore",
      draftId: request.request,
      source: { ...request.source, partial: false },
    });
    await ok("POST", scriptPath(id), {
      titulo: "Edición posterior",
      ...(reinstated ? { partes: [resolve[0]!.text] } : {}),
    });
    const beforeRetry = await historyOf(id);
    expect(
      byId(beforeRetry.comments, first).resolved,
      "ERROR: falta la resolución de V2. POR QUÉ: el corte simulado debe dejar pendiente su reapertura. CÓMO: revisá la preparación del caso en document-comments.test.ts.",
    ).toMatchObject({ revision: 2 });

    const repeated = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);

    expect(
      repeated.revision.number,
      "ERROR: el reenvío devolvió otra versión. POR QUÉ: la restauración ya figura como V3. CÓMO: revisá la búsqueda por pedido en routes/history.ts.",
    ).toBe(3);
    const afterRetry = await historyOf(id);
    expect(
      afterRetry.revisions,
      "ERROR: cambió el historial al reenviar. POR QUÉ: el pedido debe recuperar V3 sin escribir otra versión. CÓMO: revisá el retorno del reintento en routes/history.ts.",
    ).toEqual(beforeRetry.revisions);
    expect(
      byId(afterRetry.comments, first).resolved?.revision,
      "ERROR: la reapertura no coincide con el texto vigente. POR QUÉ: la edición posterior puede haber recuperado el cambio que resolvió el comentario. CÓMO: revisá la recuperación en storage/document-comments.ts.",
    ).toBe(reinstated ? 2 : undefined);
    expect(
      await read(id),
      "ERROR: cambió la edición posterior. POR QUÉ: recuperar los comentarios de V3 debe conservar el título y las palabras vigentes. CÓMO: revisá el retorno del reintento en routes/history.ts.",
    ).toMatchObject({
      titulo: "Edición posterior",
      partes: expect.arrayContaining([expect.objectContaining({ texto: reinstated ? resolve[0]!.text : BODY[0] })]),
    });
  });

  it("conserva una reapertura manual al reenviar la aceptación de la versión vigente", async () => {
    const { id, first, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    const { version } = await historyOf(id);
    const request = { request: newId(), expected: version, source: { candidate: proposal.id } };
    const accepted = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);
    await ok("PUT", `${pathOf(id)}/comments/${first}`, { resolved: false });
    const beforeRetry = await historyOf(id);
    expect(
      byId(beforeRetry.comments, first).resolved,
      "ERROR: no se reabrió el comentario. POR QUÉ: hay que probar un cambio manual dentro de la versión vigente. CÓMO: revisá editComment en storage/document-comments.ts.",
    ).toBeUndefined();

    const repeated = await ok<Applied>("POST", `${pathOf(id)}/apply`, request);

    expect(
      repeated.revision,
      "ERROR: el reenvío cambió la versión. POR QUÉ: la aceptación ya se confirmó. CÓMO: revisá el reintento en routes/history.ts.",
    ).toEqual(accepted.revision);
    expect(
      await historyOf(id),
      "ERROR: el reenvío modificó el historial o el comentario reabierto. POR QUÉ: el cambio manual ocurrió después de confirmar. CÓMO: revisá el comprobante en storage/document-comments.ts.",
    ).toEqual(beforeRetry);
  });

  it("keeps the one the person resolved by hand, also when its change goes in and out", async () => {
    const { id, first, message, resolve, leave } = await batch();
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    await ok("PUT", `${pathOf(id)}/comments/${first}`, { resolved: true });
    const byHand = byId(await commentsOf(id), first).resolved;
    await apply(id, { candidate: proposal.id });
    expect(byId(await commentsOf(id), first).resolved).toEqual(byHand);
    await apply(id, { revision: 1 });
    expect(byId(await commentsOf(id), first).resolved).toEqual(byHand);
  });

  it("keeps it resolved when the version that comes back already had what it asked for", async () => {
    const id = await newScript(["Borrá la que tiene menos filas.", ...BODY.slice(1)]);
    await ok("POST", scriptPath(id), { partes: BODY });
    const own = await comment(id, 1, "Volvé a la de antes");
    const message = await ask(id, [own]);
    const resolve = [{ comments: [own], text: "Borrá la que tiene menos filas." }];
    const proposal = await proposalOf(id, await answer(id, message, { resolve }));
    await apply(id, { candidate: proposal.id });
    await ok("POST", scriptPath(id), { partes: ["Borrá la que tiene menos filas.", ...BODY.slice(2)] });
    await apply(id, { revision: 1 });
    expect(byId(await commentsOf(id), own).resolved).toBeDefined();
    await apply(id, { revision: 2 });
    expect(byId(await commentsOf(id), own).resolved).toBeUndefined();
  });

  it("leaves alone the phrase that changed meanwhile and goes on with the others", async () => {
    const { id, first, third, message, resolve, leave } = await batch();
    await ok("POST", scriptPath(id), { partes: ["Abrí solo la nueva.", ...BODY.slice(1)] });
    const proposal = await proposalOf(id, await answer(id, message, { resolve, leave }));
    expect((proposal.content.partes as { texto: string }[]).map(({ texto }) => texto)).toEqual([
      "Abrí solo la nueva.",
      resolve[1]!.text,
      resolve[2]!.text,
      BODY[3],
    ]);
    const after = await commentsOf(id);
    expect(byId(after, first)).toMatchObject({ field: null, replies: [{ author: "claude" }] });
    await apply(id, { candidate: proposal.id });
    expect(byId(await commentsOf(id), first).resolved).toBeUndefined();
    expect(byId(await commentsOf(id), third).resolved).toBeDefined();
  });

  it("a reply can only address comments requested in its own conversation", async () => {
    const id = await newScript();
    const first = await comment(id, 1, "¿Qué planillas?");
    const second = await comment(id, 2, "¿Qué hora?");
    const original = await ask(id, [first]);
    const message = newId();
    const thread = newId();
    await ok("POST", `${scriptPath(id)}/chat`, {
      id: message,
      thread,
      text: "Resolvé esto",
      provider: "claude",
      comments: [second],
    });
    const diagnosis =
      "ERROR: Faro cruzó comentarios. POR QUÉ: respondería otro pedido. CÓMO: revisá withReply en storage/document-chat.ts.";
    const leave = [{ comment: second, reason: "¿De qué día?" }];
    const mixed = [...leave, { comment: first, reason: "¿De qué mes?" }];
    expect((await answer(id, message, { leave: mixed }))[0], `${diagnosis}`).toBe(400);
    const [status, { messages }] = await answer(id, message, { leave });
    expect(status, `${diagnosis}`).toBe(200);
    expect(messages.at(-1), `${diagnosis}`).toMatchObject({ thread, answers: [message] });
    const comments = await commentsOf(id);
    expect(byId(comments, first).replies, `${diagnosis}`).toEqual([]);
    expect(byId(comments, second).replies, `${diagnosis}`).toMatchObject([{ text: "¿De qué día?" }]);
    expect((await answer(id, original, { leave: [mixed[1]] }))[0], `${diagnosis}`).toBe(200);
  });

  it("asks for an answer to every comment, once, and only to those", async () => {
    const { id, first, message, resolve, leave } = await batch();
    const other = await comment(id, 4, "Otro", "equipo");
    const refused = async (extra: object) => {
      const [status, { error }] = await answer(id, message, extra);
      expect(status).toBe(400);
      return error;
    };
    expect(await refused({})).toContain(first);
    expect(await refused({ resolve })).toContain(leave[0]!.comment);
    expect(await refused({ resolve, leave: [...leave, { comment: first, reason: "No" }] })).toContain(first);
    expect(await refused({ resolve, leave: [...leave, { comment: other, reason: "No" }] })).toContain(other);
    expect(await refused({ resolve, leave: [{ comment: leave[0]!.comment, reason: " " }] })).toContain("motivo");
    const joined = [{ comments: [first, resolve[2]!.comments[0]!], text: "Todo junto." }, resolve[1]!];
    expect(await refused({ resolve: joined, leave })).toContain("distintas");
    const apart = resolve[1]!.comments.map((one) => ({ comments: [one], text: "Mirala." }));
    expect(await refused({ resolve: [resolve[0]!, ...apart, resolve[2]!], leave })).toContain("pisan");
    expect(await refused({ resolve, leave, replace: [{ message, text: "x" }] })).toContain("solos");
    expect((await historyOf(id)).candidates).toEqual([]);
    expect(byId(await commentsOf(id), leave[0]!.comment).replies).toEqual([]);
  });

  it("does not wait for a comment the person already resolved or deleted", async () => {
    const { id, first, fourth, message, resolve } = await batch();
    await ok("PUT", `${pathOf(id)}/comments/${first}`, { resolved: true });
    await ok("DELETE", `${pathOf(id)}/comments/${fourth}`);
    const proposal = await proposalOf(id, await answer(id, message, { resolve }));
    expect(proposal.addresses).toHaveLength(2);
    expect((proposal.content.partes as { texto: string }[])[0]!.texto).toBe(BODY[0]);
  });

  it("cannot lose protected words without saying it", async () => {
    const { id, message, resolve, leave } = await batch();
    await ok("POST", `${pathOf(id)}/protections`, { id: newId(), mode: "words", field: "body-3", quote: BODY[2] });
    const [status] = await answer(id, message, { resolve, leave });
    expect(status).toBe(423);
    const kept = resolve.slice(0, 2);
    const left = [...leave, { comment: resolve[2]!.comments[0]!, reason: "Está protegida." }];
    await proposalOf(id, await answer(id, message, { resolve: kept, leave: left }));
  });
});

it.each([
  { picked: 0, twins: false },
  { picked: 1, twins: false },
  { picked: 0, twins: true },
  { picked: 1, twins: true },
  { picked: null, twins: true },
])("tracks a repeated change in an idea (pick $picked, identical sentences $twins)", async ({ picked, twins }) => {
  const body = twins ? "Abrí la planilla. Abrí la planilla." : "Abrí la planilla. Cerrá la planilla.";
  const idea = await ok<Idea>("POST", "/api/ideas", { title: "Las planillas", body }, asClaude);
  const path = pathOf(idea.id, "ideas");
  const { version } = await historyOf(idea.id, "ideas");
  const quote = twins ? "Abrí la planilla." : "planilla";
  const comments: string[] = [];
  for (const from of [letters(body).indexOf(letters(quote)), letters(body).lastIndexOf(letters(quote))]) {
    const before = letters(body).slice(0, from);
    const after = letters(body).slice(from + letters(quote).length);
    const place = { field: "body", before, after, version, alone: false };
    const sent = { id: newId(), text: "Cambiá el nombre.", quote, place };
    await ok("POST", `${path}/comments`, sent);
    comments.push(sent.id);
  }
  const message = newId();
  const chat = `/api/ideas/${idea.id}`;
  await ok("POST", `${chat}/messages`, { id: message, text: "Resolvelos", provider: "claude", comments });
  const resolve = comments.map((one) => ({ comments: [one], text: twins ? "Abrí el archivo." : "archivo" }));
  const { messages } = await ok<Idea>("POST", `${chat}/reply`, { answers: message, message: "Va.", resolve }, asClaude);
  const applied = await ok<Applied>("POST", `${path}/apply`, {
    request: newId(),
    expected: (await historyOf(idea.id, "ideas")).version,
    source: { candidate: messages.at(-1)!.proposal },
    picks: picked === null ? undefined : [{ ...over(picked), list: "body" }],
  });
  expect(applied.comments).toEqual(picked === null ? { resolved: 2, left: 0 } : { resolved: 1, left: 1 });
  const after = await commentsOf(idea.id, "ideas");
  for (const [index, own] of comments.entries())
    expect(byId(after, own).resolved?.revision).toBe(
      picked === null || picked === index ? applied.revision.number : undefined,
    );
  await ok("POST", `${path}/apply`, {
    request: newId(),
    expected: (await historyOf(idea.id, "ideas")).version,
    source: { revision: 1 },
  });
  expect((await commentsOf(idea.id, "ideas")).map((one) => one.resolved)).toEqual([undefined, undefined]);
});

it("an idea keeps its comments the same way, and forgets them with it", async () => {
  const body = "Un cliente pregunta por un auto.\n\nLe contestás con el precio.";
  const idea = await ok<Idea>("POST", "/api/ideas", { title: "La consulta", body }, asClaude);
  const quote = "Le contestás con el precio.";
  const place = { field: "body", before: letters(body).slice(0, 27).slice(-40), after: "", alone: true };
  const { version } = await historyOf(idea.id, "ideas");
  const sent = { id: newId(), text: "¿Y el modelo?", quote, place: { ...place, version } };
  await ok("POST", `${pathOf(idea.id, "ideas")}/comments`, sent);
  const message = newId();
  const chat = `/api/ideas/${idea.id}`;
  await ok("POST", `${chat}/messages`, { id: message, text: "Resolvelo", provider: "claude", comments: [sent.id] });
  const resolve = [{ comments: [sent.id], text: "Le contestás con el modelo y el precio." }];
  const { messages } = await ok<Idea>("POST", `${chat}/reply`, { answers: message, message: "Va.", resolve }, asClaude);
  const applied = await ok<Applied>("POST", `${pathOf(idea.id, "ideas")}/apply`, {
    request: newId(),
    expected: (await historyOf(idea.id, "ideas")).version,
    source: { candidate: messages.at(-1)!.proposal },
  });
  expect(applied.comments).toEqual({ resolved: 1, left: 0 });
  expect((await commentsOf(idea.id, "ideas"))[0]!.resolved).toBeDefined();
});
it("dos frases eliminadas mantienen dos comentarios pendientes", async () => {
  const id = await newScript();
  const first = await comment(id, 1, "Revisá el arranque");
  const second = await comment(id, 2, "Aclaralo");
  expect((await commentsOf(id)).map((c) => c.field)).toEqual(["body-1", "body-2"]);
  await ok("POST", scriptPath(id), { partes: BODY.slice(2) });
  const [status, history] = await reloop.json<DocumentHistory>("GET", pathOf(id));
  expect(status).toBe(200);
  expect(history.comments.map((c) => [c.id, c.revision, c.field])).toEqual([
    [first, 1, null],
    [second, 1, null],
  ]);
});
