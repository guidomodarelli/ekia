// @vitest-environment node
/** The history of ideas and scripts over the real server and a real bucket: who wrote each version and from which one. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DocumentHistory, Revision } from "../../web/src/comun/revisions.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import { newScript, replaceScriptContent, type Script } from "../../web/src/server/storage/preproduction.ts";
import { confirmRevision } from "../../web/src/server/storage/revisions.ts";
import { changeScript, savedAt, scriptKey } from "../../web/src/server/storage/script-documents.ts";
import { startTestServer, type BucketAccess, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

const asClaude = { headers: { "x-reloop-author": "claude" } };
const script = {
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última?", placa: "¿Cuál?", tomas: [{ plano: "medio" }] }],
  partes: [{ texto: "Abrí las dos planillas." }, { texto: "Compará la hora." }],
  cierre: "¿Cómo las distinguís?",
  cierre_tomas: [{ plano: "primer_plano" }],
  recursos: { mensaje: "Mirá https://example.com/guia" },
};

async function saveAsClaude(id: string, changes: object = {}): Promise<Script> {
  const [status, saved] = await reloop.json<Script>("PUT", `/api/preproduction/scripts/${id}`, {
    json: { ...script, ...changes },
    ...asClaude,
  });
  expect({ status, saved }).toMatchObject({ status: 200 });
  return saved;
}
async function edit(id: string, changes: object): Promise<Script> {
  const [status, saved] = await reloop.json<Script>("POST", `/api/preproduction/scripts/${id}`, { json: changes });
  expect({ status, saved }).toMatchObject({ status: 200 });
  return saved;
}
async function historyOf(path: string): Promise<DocumentHistory> {
  const [status, history] = await reloop.json<DocumentHistory>("GET", `/api/history/${path}`);
  expect(status).toBe(200);
  return history;
}
async function revisionOf(path: string, number: number): Promise<Revision> {
  const [status, revision] = await reloop.json<Revision>("GET", `/api/history/${path}/${number}`);
  expect(status).toBe(200);
  return revision;
}
const confirm = (path: string) => reloop.json<Revision>("POST", `/api/history/${path}`);
/** Number, base and author, oldest first. */
const outline = (history: DocumentHistory) =>
  history.revisions
    .map(({ number, base, author }) => [number, base, author] as const)
    .sort(([first], [second]) => first - second);
/** The bucket with one operation replaced. */
const bucketWith = (changes: Partial<BucketAccess>): { VIDEOS: BucketAccess } => ({
  VIDEOS: new Proxy(reloop.bucket, {
    get(target, property) {
      const member = (changes as Record<PropertyKey, unknown>)[property] ?? Reflect.get(target, property);
      return typeof member === "function" ? member.bind(target) : member;
    },
  }),
});

describe("Historial de un guion", () => {
  it("numera lo que manda Claude y conserva tomas, placas y enlaces", async () => {
    const id = "20261229-100000";
    await saveAsClaude(id);
    await saveAsClaude(id, { titulo: "Otra vuelta" });
    const history = await historyOf(`scripts/${id}`);
    expect(outline(history)).toEqual([
      [1, null, "claude"],
      [2, 1, "claude"],
    ]);
    expect(history.draft).toBeNull();
    const { content } = await revisionOf(`scripts/${id}`, 1);
    const live = await reloop.json<Script>("GET", `/api/preproduction/scripts/${id}`);
    expect(content).toMatchObject({
      titulo: "Dos planillas",
      ganchos: [{ placa: "¿Cuál?", tomas: [{ plano: "medio" }] }],
      cierre_tomas: live[1].cierre_tomas,
      recursos: live[1].recursos,
    });
    expect(JSON.stringify(content)).toContain("https://example.com/guia");
  });

  it("deja lo que se guarda solo como un borrador y lo confirma antes de que Claude lo reemplace", async () => {
    const id = "20261229-100100";
    await saveAsClaude(id);
    await edit(id, { cierre: "¿Cuál abrís?" });
    await edit(id, { cierre: "¿Cuál abrís primero?" });
    const drafted = await historyOf(`scripts/${id}`);
    expect(outline(drafted)).toEqual([[1, null, "claude"]]);
    expect(drafted.draft).toMatchObject({ author: "person", base: 1, content: { cierre: "¿Cuál abrís primero?" } });

    await saveAsClaude(id, { cierre: "¿Cómo lo hacés vos?" });
    expect(outline(await historyOf(`scripts/${id}`))).toEqual([
      [1, null, "claude"],
      [2, 1, "person"],
      [3, 2, "claude"],
    ]);
    expect((await revisionOf(`scripts/${id}`, 2)).content.cierre).toBe("¿Cuál abrís primero?");
  });

  it("confirma una sola vez aunque se repita el pedido, también a la vez", async () => {
    const id = "20261229-100200";
    await saveAsClaude(id);
    await edit(id, { titulo: "Con mi título" });
    const answers = await Promise.all(Array.from({ length: 5 }, () => confirm(`scripts/${id}`)));
    expect(answers.map(([status, revision]) => [status, revision.number])).toEqual(answers.map(() => [200, 2]));
    expect((await historyOf(`scripts/${id}`)).draft).toBeNull();
    expect((await historyOf(`scripts/${id}`)).revisions).toHaveLength(2);
  });

  it("reconoce un reintento que llega cuando ya hay versiones más nuevas", async () => {
    const id = "20261229-100300";
    await saveAsClaude(id);
    const late = await edit(id, { titulo: "Primero" });
    await confirm(`scripts/${id}`);
    await edit(id, { titulo: "Segundo" });
    await confirm(`scripts/${id}`);
    const repeated = await confirmRevision(reloop.bindings, "scripts", late, savedAt(late));
    expect(repeated.number).toBe(2);
    expect((await historyOf(`scripts/${id}`)).revisions).toHaveLength(3);
  });

  it("no agrega una versión por el estado, la revisión de una frase o un guardado sin cambios", async () => {
    const id = "20261229-100400";
    await saveAsClaude(id, { estado: "en revisión" });
    await edit(id, { estado: "por grabar" });
    await edit(id, { titulo: script.titulo });
    await saveAsClaude(id);
    const history = await historyOf(`scripts/${id}`);
    expect([history.revisions.length, history.draft]).toEqual([1, null]);
  });

  it("abre un guion anterior al historial sin inventarle versiones y guarda el original al cambiarlo", async () => {
    const id = "20261229-100500";
    const old: Partial<Script> = newScript(script, id, null);
    await reloop.bucket.put(scriptKey(id), JSON.stringify(old));
    const opened = await historyOf(`scripts/${id}`);
    expect(opened.revisions).toEqual([]);
    expect(opened.draft).toMatchObject({ author: null, base: null, content: { titulo: "Dos planillas" } });

    await edit(id, { titulo: "Con otro título" });
    const history = await historyOf(`scripts/${id}`);
    expect(outline(history)).toEqual([[1, null, null]]);
    expect(history.revisions[0]?.at).toBe(savedAt(old as Script));
    expect((await revisionOf(`scripts/${id}`, 1)).content.titulo).toBe("Dos planillas");
    expect(history.draft).toMatchObject({ author: "person", base: 1 });
  });

  it("recupera la versión de Claude si se cortó antes de confirmarla", async () => {
    const id = "20261229-100600";
    // the live document was written and the process died before its revision
    await changeScript(reloop.bindings, id, (current) => newScript(script, id, current), { author: "claude" });
    const interrupted = await historyOf(`scripts/${id}`);
    expect(interrupted.revisions).toEqual([]);
    expect(interrupted.draft).toMatchObject({ author: "claude", content: { titulo: "Dos planillas" } });
    await edit(id, { titulo: "Mi cambio" });
    expect(outline(await historyOf(`scripts/${id}`))).toEqual([[1, null, "claude"]]);
  });

  it("no cambia el guion si no pudo conservar lo que reemplaza", async () => {
    const id = "20261229-100700";
    await saveAsClaude(id);
    await edit(id, { titulo: "Mi borrador" });
    const broken = bucketWith({
      put: async (key: string, ...rest: [string, object?]) => {
        if (key.startsWith("history/")) throw new Error("disco lleno");
        return await reloop.bucket.put(key, ...rest);
      },
    });
    const failed = changeScript(broken as never, id, (current) => newScript(script, id, current), { author: "claude" });
    await expect(failed).rejects.toThrow("disco lleno");
    const [, live] = await reloop.json<Script>("GET", `/api/preproduction/scripts/${id}`);
    expect(live.titulo).toBe("Mi borrador");
    expect((await historyOf(`scripts/${id}`)).revisions).toHaveLength(1);
  });

  it("no pisa la versión que otro confirmó con el mismo número", async () => {
    const id = "20261229-101000";
    const ours = await changeScript(reloop.bindings, id, (current) => newScript(script, id, current), {
      author: "claude",
    });
    let crossed = false;
    const slow = bucketWith({
      put: async (key: string, ...rest: [string, object?]) => {
        if (!crossed && key.startsWith("history/revisions/")) {
          crossed = true;
          const rival = { ...ours, titulo: "Otra", draft: { ...ours.draft!, id: "rival0000000" } };
          await confirmRevision(reloop.bindings, "scripts", rival, savedAt(rival));
        }
        return await reloop.bucket.put(key, ...rest);
      },
    });
    const confirmed = await confirmRevision(slow as never, "scripts", ours, savedAt(ours));
    expect(confirmed.number).toBe(2);
    const titles = [];
    for (const number of [1, 2]) titles.push((await revisionOf(`scripts/${id}`, number)).content.titulo);
    expect(titles).toEqual(["Otra", script.titulo]);
  });

  it("guarda lo que mandó Claude aunque se haya cortado antes de confirmarlo", async () => {
    const id = "20261229-101100";
    await changeScript(reloop.bindings, id, (current) => newScript({ ...script, titulo: "A" }, id, current), {
      author: "claude",
    });
    await saveAsClaude(id, { titulo: "B" });
    const titles = [];
    for (const number of [1, 2]) titles.push((await revisionOf(`scripts/${id}`, number)).content.titulo);
    expect(titles).toEqual(["A", "B"]);
  });

  it("no mezcla una restauración cortada con lo que la persona escribe después", async () => {
    const id = "20261229-101200";
    await saveAsClaude(id, { titulo: "Uno" });
    await saveAsClaude(id, { titulo: "Dos" });
    const { version } = await historyOf(`scripts/${id}`);
    const { content } = await revisionOf(`scripts/${id}`, 1);
    const request = "c0a7e0000001";
    await changeScript(reloop.bindings, id, (current) => replaceScriptContent(current!, content), {
      author: "person",
      origin: "restore",
      draftId: request,
      source: { revision: 1, partial: false },
    });
    await edit(id, { cierre: "¿Y ahora?" });
    const history = await historyOf(`scripts/${id}`);
    expect(history.revisions[0]).toMatchObject({ number: 3, origin: "restore" });
    expect(history.draft).toMatchObject({ origin: "edit", base: 3 });
    // the retry finds what it had already done
    const [status, answer] = await reloop.json<{ revision: Revision }>("POST", `/api/history/scripts/${id}/apply`, {
      json: { request, expected: version, source: { revision: 1 } },
    });
    expect([status, answer.revision.number]).toEqual([200, 3]);
  });

  it("conserva el historial en la papelera y lo olvida cuando se vacía", async () => {
    const id = "20261229-100800";
    await saveAsClaude(id);
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [id] } });
    expect((await reloop.json("GET", `/api/history/scripts/${id}`))[0]).toBe(404);
    await reloop.json("POST", "/api/preproduction/restore", { json: { ids: [id] } });
    expect((await historyOf(`scripts/${id}`)).revisions).toHaveLength(1);

    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [id] } });
    const trashKey = `preproduction/trash/${id}.json`;
    const trashed = await (await reloop.bucket.get(trashKey))!.json<Script>();
    await reloop.bucket.put(trashKey, JSON.stringify({ ...trashed, borrado: 1 }));
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [] } });
    expect((await reloop.bucket.list({ prefix: `history/revisions/scripts/${id}/` })).objects).toEqual([]);
  });

  it("explica una versión o un documento que no están", async () => {
    const id = "20261229-100900";
    await saveAsClaude(id);
    for (const [path, message] of [
      [`scripts/${id}/9`, "Esa versión no está en el historial"],
      [`scripts/${id}/0`, "Esa versión no está en el historial"],
      [`scripts/${id}/uno`, "Esa versión no está en el historial"],
      ["scripts/20200101-000000", "Ese guion no existe"],
      ["ideas/aaaaaaaaaaaa", "Esa idea no existe"],
      ["videos/aaaaaaaaaaaa", "No encontrado"],
    ] as const) {
      const [status, body] = await reloop.json<{ error: string }>("GET", `/api/history/${path}`);
      expect([path, status, body.error]).toEqual([path, 404, expect.stringContaining(message)]);
    }
  });
});

describe("Historial de una idea", () => {
  it("guarda lo que se dictó, la idea ordenada y cada cambio con su base y sus vínculos", async () => {
    const [, other] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Otra idea" }, ...asClaude });
    const [, raw] = await reloop.json<Idea>("POST", "/api/ideas", { json: { raw: "contar lo de las planillas" } });
    expect((await historyOf(`ideas/${raw.id}`)).draft).toMatchObject({ author: "person", base: null });
    await reloop.json("POST", `/api/ideas/${raw.id}/organize`, {
      json: { title: "Dos planillas", body: "Con hora.", links: [{ id: other.id, kind: "related" }] },
      ...asClaude,
    });
    const path = `ideas/${raw.id}`;
    const { version } = await historyOf(path);
    await reloop.json("PATCH", `/api/ideas/${raw.id}`, { json: { body: "Con la hora a la vista.", version } });
    await reloop.json("PATCH", `/api/ideas/${raw.id}`, { json: { status: "doing" } });
    await reloop.json("POST", `/api/ideas/${raw.id}/messages`, {
      json: { id: "a1b2c3d4e5f6", text: "Acortala", provider: "claude" },
    });
    const expected = (await historyOf(path)).version;
    const [, answered] = await reloop.json<Idea>("POST", `/api/ideas/${raw.id}/reply`, {
      json: { answers: "a1b2c3d4e5f6", message: "Listo", body: "Hora a la vista.", version: expected },
      ...asClaude,
    });
    const source = { candidate: answered.messages.at(-1)!.proposal! };
    const accepted = { request: "b1b2c3d4e5f6", expected, source };
    // sent twice at once and once more later: one version
    const answers = await Promise.all(
      [1, 2].map(() => reloop.json("POST", `/api/history/${path}/apply`, { json: accepted })),
    );
    answers.push(await reloop.json("POST", `/api/history/${path}/apply`, { json: accepted }));
    expect(answers.map(([status]) => status)).toEqual([200, 200, 200]);
    const history = await historyOf(path);
    expect(outline(history)).toEqual([
      [1, null, "person"],
      [2, 1, "claude"],
      [3, 2, "person"],
      [4, 3, "person"],
    ]);
    expect(history.revisions[0]).toMatchObject({ origin: "proposal", source: { ...source, partial: false } });
    const bodies = [];
    for (const number of [1, 2, 3, 4]) bodies.push((await revisionOf(`ideas/${raw.id}`, number)).content.body);
    expect(bodies).toEqual(["", "Con hora.", "Con la hora a la vista.", "Hora a la vista."]);
    expect((await revisionOf(`ideas/${raw.id}`, 1)).content.raw).toBe("contar lo de las planillas");
    expect(JSON.stringify((await revisionOf(`ideas/${raw.id}`, 2)).content.links)).toContain(other.id);
  });

  it("olvida el historial de una idea borrada sin tocar el de las otras", async () => {
    const [, kept] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Queda" }, ...asClaude });
    const [, gone] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Se va" }, ...asClaude });
    await reloop.json("DELETE", `/api/ideas/${gone.id}`);
    expect((await reloop.bucket.list({ prefix: `history/revisions/ideas/${gone.id}/` })).objects).toEqual([]);
    expect((await historyOf(`ideas/${kept.id}`)).revisions).toHaveLength(1);
  });
});
