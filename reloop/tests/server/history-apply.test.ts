// @vitest-environment node
/** Bringing back an older version, accepting a proposal and what happens when someone else wrote in between. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newContentId } from "../../web/src/comun/content-id.ts";
import type { Pick } from "../../web/src/comun/document-pieces.ts";
import type {
  ApplyPreview,
  ApplyRequest,
  Candidate,
  DocumentHistory,
  Revision,
} from "../../web/src/comun/revisions.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import { claimCandidate, decideCandidate, releaseCandidate } from "../../web/src/server/storage/candidates.ts";
import { changeScript } from "../../web/src/server/storage/script-documents.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

type Applied = { revision: Revision; document: Script; lost: string[] };
type Failure = {
  error: string;
  conflict?: boolean;
  version?: string;
  places?: unknown;
  current?: Script;
  proposal?: Script;
  original?: Script | null;
};
const asClaude = { headers: { "x-reloop-author": "claude" } };
const lines = (...texts: string[]) => texts.map((texto) => ({ texto }));
const script = {
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última?", placa: "¿Cuál?", tomas: [{ plano: "medio" }] }],
  partes: lines("Abrí las dos planillas.", "Compará la hora.", "Quedate con la más nueva."),
  cierre: "¿Cómo las distinguís?",
};
let count = 0;
const nextId = () => `20261229-11${String(count++).padStart(4, "0")}`;

async function send<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const save = (id: string, changes: object = {}) =>
  send<Script>("PUT", `/api/preproduction/scripts/${id}`, { ...script, ...changes }, asClaude);
const edit = (id: string, changes: object) => send<Script>("POST", `/api/preproduction/scripts/${id}`, changes);
const live = (id: string) => send<Script>("GET", `/api/preproduction/scripts/${id}`);
const historyOf = (path: string) => send<DocumentHistory>("GET", `/api/history/${path}`);
const texts = (document: { partes: { texto: string }[] }) => document.partes.map(({ texto }) => texto);

async function requestFor(path: string, source: ApplyRequest["source"], picks?: Pick[]): Promise<ApplyRequest> {
  const { version } = await historyOf(path);
  return { request: newContentId(), expected: version, source, ...(picks ? { picks } : {}) };
}
const apply = <Answer = Applied>(path: string, request: ApplyRequest) =>
  reloop.json<Answer>("POST", `/api/history/${path}/apply`, { json: request });
async function applied(path: string, source: ApplyRequest["source"], picks?: Pick[]): Promise<Applied> {
  const [status, answer] = await apply(path, await requestFor(path, source, picks));
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const propose = (path: string, change: object) =>
  send<Candidate>("POST", `/api/history/${path}/candidates`, change, asClaude);
/** Seven versions, each one with its own closing. */
async function sevenVersions(id: string): Promise<void> {
  for (let number = 1; number <= 7; number++)
    await save(id, {
      ganchos: [{ dice: `Gancho ${number}`, placa: `Placa ${number}`, tomas: [{ plano: "medio" }] }],
      partes: lines(`Cuerpo ${number}.`),
    });
}

describe("Restaurar una versión", () => {
  it("recupera la versión de la idea junto al vínculo en una restauración parcial", async () => {
    const id = nextId();
    const original = await send<Idea>("POST", "/api/ideas", { title: "La hora" });
    await send("POST", "/api/history/ideas/" + original.id);
    await save(id, { idea_id: original.id, idea_draft: original.draft!.id });
    const next = await send<Idea>("POST", "/api/ideas", { title: "El día" });
    await save(id, { idea_id: next.id });
    const { document } = await applied("scripts/" + id, { revision: 1 }, [{ field: "idea_id" }]);
    expect(
      [document.idea_id, document.idea_revision],
      "ERROR: se recuperó un vínculo incompleto. POR QUÉ: el número pertenece a una sola idea. CÓMO: agrupá ambos datos en document-pieces.ts.",
    ).toEqual([original.id, 1]);
  });

  it("restaura la 2 desde la 7 como versión 8 y conserva las del medio", async () => {
    const id = nextId();
    await sevenVersions(id);
    const { revision, document } = await applied(`scripts/${id}`, { revision: 2 });
    expect(revision).toMatchObject({
      number: 8,
      base: 7,
      origin: "restore",
      author: "person",
      source: { revision: 2, partial: false },
    });
    expect([document.ganchos[0].dice, texts(document)]).toEqual(["Gancho 2", ["Cuerpo 2."]]);
    const history = await historyOf(`scripts/${id}`);
    expect(history.revisions.map(({ number }) => number)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(history.draft).toBeNull();
  });

  it("recupera solo el gancho con su placa y conserva el cuerpo de ahora", async () => {
    const id = nextId();
    await sevenVersions(id);
    const { revision, document } = await applied(`scripts/${id}`, { revision: 2 }, [{ list: "openings", from: 0 }]);
    expect(document.ganchos[0]).toMatchObject({ dice: "Gancho 2", placa: "Placa 2", tomas: [{ plano: "medio" }] });
    expect(texts(document)).toEqual(["Cuerpo 7."]);
    expect(revision.source).toEqual({ revision: 2, partial: true });
  });

  it("guarda antes el borrador que todavía no tenía versión", async () => {
    const id = nextId();
    await save(id);
    await save(id, { titulo: "Segunda" });
    await edit(id, { titulo: "Mi borrador" });
    const { revision } = await applied(`scripts/${id}`, { revision: 1 });
    expect([revision.number, revision.base]).toEqual([4, 3]);
    expect((await send<Revision>("GET", `/api/history/scripts/${id}/3`)).content.titulo).toBe("Mi borrador");
  });

  it("muestra antes qué quedaría, sin cambiar nada", async () => {
    const id = nextId();
    await sevenVersions(id);
    const before = await live(id);
    const request = await requestFor(`scripts/${id}`, { revision: 2 });
    const [status, preview] = await apply<ApplyPreview>(`scripts/${id}`, { ...request, preview: true });
    expect([status, preview.content.ganchos]).toMatchObject([200, [{ dice: "Gancho 2" }]]);
    expect(await live(id)).toEqual(before);
    expect((await historyOf(`scripts/${id}`)).revisions).toHaveLength(7);
  });

  it("cambia de lugar el gancho y el cierre que hoy son alternativas, sin duplicarlos", async () => {
    const id = nextId();
    const first = { dice: "Gancho A.", placa: "A" };
    const second = { dice: "Gancho B.", placa: "B" };
    await save(id, {
      ganchos: [first],
      variantes: [second],
      cierre: "¿Cierre A?",
      cierre_como_decirlo: "riendo",
      cierres_extra: ["¿Cierre B?"],
    });
    await save(id, {
      ganchos: [second],
      variantes: [first],
      cierre: "¿Cierre B?",
      cierre_como_decirlo: "serio",
      cierres_extra: ["¿Cierre A?"],
    });
    const { document } = await applied(`scripts/${id}`, { revision: 1 }, [
      { list: "openings", from: 0 },
      { list: "closings", from: 0 },
    ]);
    expect(document).toMatchObject({
      ganchos: [first],
      variantes: [second],
      cierre: "¿Cierre A?",
      cierre_como_decirlo: "riendo",
      cierres_extra: ["¿Cierre B?"],
    });
    expect([document.ganchos.length, document.variantes?.length, document.cierres_extra?.length]).toEqual([1, 1, 1]);
  });

  it("pide el lugar de una frase cuando cambió la estructura", async () => {
    const id = nextId();
    await save(id);
    await save(id, { partes: lines("Llamá al cliente.", "Prendé la compu.") });
    const path = `scripts/${id}`;
    const pick = { list: "lines", from: 1 } as const;
    const before = await live(id);
    const request = await requestFor(path, { revision: 1 }, [pick]);
    const [status, failure] = await apply<Failure>(path, request);
    expect([status, failure.places]).toEqual([422, [pick]]);
    expect(await live(id)).toEqual(before);
    const [placed, answer] = await apply(path, { ...request, picks: [{ ...pick, place: { before: 1 } }] });
    expect([placed, texts(answer.document)]).toEqual([
      200,
      ["Llamá al cliente.", "Compará la hora.", "Prendé la compu."],
    ]);
  });

  it("pide el lugar si entre las frases vecinas ya hay otra", async () => {
    const id = nextId();
    await save(id);
    await save(id, { partes: [script.partes[0], { texto: "Llamá al cliente." }, script.partes[2]] });
    const request = await requestFor(`scripts/${id}`, { revision: 1 }, [{ list: "lines", from: 1 }]);
    expect((await apply(`scripts/${id}`, request))[0]).toBe(422);
  });

  it("ubica sola una frase borrada entre las que tenía a los costados", async () => {
    const id = nextId();
    await save(id);
    await save(id, { partes: [script.partes[0], script.partes[2]] });
    const { document } = await applied(`scripts/${id}`, { revision: 1 }, [{ list: "lines", from: 1 }]);
    expect(texts(document)).toEqual(texts(script));
  });

  it("no aprueba el texto recuperado ni trae los comentarios de antes", async () => {
    const id = nextId();
    const first = await save(id, { estado: "en revisión" });
    await edit(id, { editado_base: first.editado, phraseReview: { id: "hook-1", vote: "up" } });
    await save(id, { ganchos: [{ dice: "Otro gancho." }] });
    await edit(id, { estado: "por grabar" });
    const { document } = await applied(`scripts/${id}`, { revision: 1 });
    expect(document.estado).toBe("en revisión");
    expect(document.phraseReviews).toBeUndefined();
  });

  it("conserva el estado si las palabras no cambian", async () => {
    const id = nextId();
    await save(id);
    await save(id, { titulo: "Otro título" });
    await edit(id, { estado: "por grabar" });
    const { document } = await applied(`scripts/${id}`, { revision: 1 }, [{ field: "titulo" }]);
    expect([document.titulo, document.estado]).toEqual(["Dos planillas", "por grabar"]);
  });

  it("no agrega una versión si ya estaba igual", async () => {
    const id = nextId();
    await save(id);
    const { revision } = await applied(`scripts/${id}`, { revision: 1 });
    expect(revision.number).toBe(1);
    expect((await historyOf(`scripts/${id}`)).revisions).toHaveLength(1);
  });

  it("no trae más texto del que entra en una idea", async () => {
    const [, idea] = await reloop.json<Idea>("POST", "/api/ideas", {
      json: { title: "Larga", body: "a".repeat(19_990) },
      ...asClaude,
    });
    await send("PATCH", `/api/ideas/${idea.id}`, { body: "b".repeat(19_990) }, asClaude);
    const path = `ideas/${idea.id}`;
    const picks: Pick[] = [{ list: "body", from: 0, place: { before: 0 } }];
    const [status, answer] = await apply<Failure>(path, await requestFor(path, { revision: 1 }, picks));
    expect([status, answer.error]).toEqual([400, expect.stringContaining("van hasta 20000")]);
    const preview = { ...(await requestFor(path, { revision: 1 }, picks)), preview: true };
    expect((await apply(path, preview))[0]).toBe(400);
    expect((await historyOf(path)).revisions).toHaveLength(2);
  });

  it("rechaza un lugar o un dato que no existen sin romperse", async () => {
    const id = nextId();
    await save(id);
    await save(id, { titulo: "Otra" });
    const path = `scripts/${id}`;
    for (const pick of [
      { list: "lines", from: 0, place: "x" },
      { list: "lines", from: 0, remove: 1 },
      { list: "openings", remove: 0 },
      { field: "toString" },
    ])
      expect([pick, (await apply(path, await requestFor(path, { revision: 1 }, [pick as Pick])))[0]]).toEqual([
        pick,
        400,
      ]);
  });

  it("rechaza un pedido incompleto o una versión que no está", async () => {
    const id = nextId();
    await save(id);
    const path = `scripts/${id}`;
    const request = await requestFor(path, { revision: 1 });
    for (const [change, expected] of [
      [{ request: "uno" }, 400],
      [{ expected: undefined }, 400],
      [{ source: {} }, 400],
      [{ picks: [] }, 400],
      [{ picks: [{ list: "lines", from: 40, place: { over: 0 } }] }, 400],
      [{ picks: [{ list: "openings", remove: 0 }] }, 400],
      [{ source: { revision: 9 } }, 404],
      [{ source: { candidate: newContentId() } }, 404],
    ] as const) {
      const [status] = await apply(path, { ...request, ...change } as never);
      expect({ change, status }).toEqual({ change, status: expected });
    }
    expect((await historyOf(path)).revisions).toHaveLength(1);
  });

  it("recupera una idea sin revivir vínculos borrados ni perder lo que se dictó", async () => {
    const [, gone] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Se va" }, ...asClaude });
    const [, raw] = await reloop.json<Idea>("POST", "/api/ideas", { json: { raw: "lo de las planillas" } });
    await send(
      "POST",
      `/api/ideas/${raw.id}/organize`,
      { title: "Dos planillas", body: "Con hora.", links: [{ id: gone.id, kind: "related" }] },
      asClaude,
    );
    await send("DELETE", `/api/ideas/${gone.id}`);
    await send("PATCH", `/api/ideas/${raw.id}`, {
      body: "Otra cosa.",
      version: (await historyOf(`ideas/${raw.id}`)).version,
    });
    const [, answer] = await apply<{ document: Idea; lost: string[] }>(
      `ideas/${raw.id}`,
      await requestFor(`ideas/${raw.id}`, { revision: 2 }),
    );
    expect(answer.document).toMatchObject({ body: "Con hora.", links: [], raw: "lo de las planillas" });
    expect(answer.lost).toEqual(["El vínculo con una idea borrada"]);
    const [, first] = await apply<{ document: Idea }>(
      `ideas/${raw.id}`,
      await requestFor(`ideas/${raw.id}`, { revision: 1 }),
    );
    expect(first.document).toMatchObject({ title: "Dos planillas", body: "" });
    expect(first.document.organizedAt).not.toBeNull();
  });
});

describe("Propuestas y escrituras cruzadas", () => {
  it("guarda una propuesta sin tocar el documento y la acepta como una versión", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const candidate = await propose(path, { cierre: "¿Cuál abrís primero?" });
    expect([candidate.base, (await live(id)).cierre]).toEqual([1, script.cierre]);
    expect((await historyOf(path)).candidates).toMatchObject([{ id: candidate.id, base: 1, author: "claude" }]);
    const { revision, document } = await applied(path, { candidate: candidate.id });
    expect(revision).toMatchObject({ number: 2, base: 1, origin: "proposal", source: { candidate: candidate.id } });
    expect([document.cierre, texts(document)]).toEqual(["¿Cuál abrís primero?", texts(script)]);
    expect((await historyOf(path)).candidates).toEqual([]);
    expect(await send<Candidate>("GET", `/api/history/${path}/candidates/${candidate.id}`)).toMatchObject({
      content: { cierre: "¿Cuál abrís primero?" },
      decision: { result: "accepted", revision: 2 },
    });
    // another tab cannot discard what was already accepted
    expect((await reloop.json("DELETE", `/api/history/${path}/candidates/${candidate.id}`))[0]).toBe(409);
    expect(await send<Candidate>("GET", `/api/history/${path}/candidates/${candidate.id}`)).toMatchObject({
      decision: { result: "accepted" },
    });
    // undoing it is one more version
    const undone = await applied(path, { revision: 1 });
    expect([undone.revision.number, undone.document.cierre]).toEqual([3, script.cierre]);
  });

  it("frena la que llega tarde, conserva la edición y deja sumar solo una parte", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    for (let number = 1; number <= 4; number++) await save(id, { titulo: `Título ${number}` });
    const candidate = await propose(path, {
      base: 4,
      cierre: "¿Cuál abrís primero?",
      partes: lines("Abrí las dos planillas juntas.", "Compará la hora.", "Quedate con la más nueva."),
    });
    await edit(id, { cierre: "Mi cierre, ¿qué te parece?" });
    await send("POST", `/api/history/${path}`);
    const [status, late] = await apply<Failure>(path, await requestFor(path, { candidate: candidate.id }));
    expect(status).toBe(409);
    expect([late.original?.cierre, late.current?.cierre, late.proposal?.cierre]).toEqual([
      script.cierre,
      "Mi cierre, ¿qué te parece?",
      "¿Cuál abrís primero?",
    ]);
    expect((await live(id)).cierre).toBe("Mi cierre, ¿qué te parece?");
    const { revision, document } = await applied(path, { candidate: candidate.id }, [{ list: "lines", from: 0 }]);
    expect([revision.number, revision.base]).toEqual([6, 5]);
    expect([document.cierre, texts(document)[0]]).toEqual([
      "Mi cierre, ¿qué te parece?",
      "Abrí las dos planillas juntas.",
    ]);
  });

  it("suma dos de tres cambios como una versión con esos dos y deja los tres a la vista", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const candidate = await propose(path, {
      partes: lines("Abrí las dos a la vez.", "Mirá la hora de las dos.", "Trabajá en la más nueva."),
    });
    const picks: Pick[] = [
      { list: "lines", from: 0 },
      { list: "lines", from: 2 },
    ];
    const request = await requestFor(path, { candidate: candidate.id }, picks);
    // the double click
    const answers = await Promise.all([apply(path, request), apply(path, request)]);
    expect(answers.map(([status]) => status)).toEqual([200, 200]);
    expect(texts(await live(id))).toEqual(["Abrí las dos a la vez.", "Compará la hora.", "Trabajá en la más nueva."]);
    const { revisions, candidates } = await historyOf(path);
    expect(revisions).toMatchObject([
      { number: 2, base: 1, origin: "proposal", source: { candidate: candidate.id, partial: true } },
      { number: 1 },
    ]);
    expect(candidates).toEqual([]);
    expect(texts((await send<Revision>("GET", `/api/history/${path}/1`)).content as unknown as Script)).toEqual(
      script.partes.map(({ texto }) => texto),
    );
    // what was proposed stays apart from what went in
    const kept = await send<Candidate>("GET", `/api/history/${path}/candidates/${candidate.id}`);
    expect(texts(kept.content as unknown as Script)[1]).toBe("Mirá la hora de las dos.");
  });

  it("avisa antes de guardar si la parte elegida no va con el texto de ahora", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const candidate = await propose(path, {
      forma: "texto_corto",
      ganchos: [{ dice: "Mirá la hora." }],
      partes: [],
      cierre: "",
    });
    const alone = await requestFor(path, { candidate: candidate.id }, [{ field: "forma" }]);
    for (const preview of [true, false]) {
      const [status, failure] = await apply<Failure>(path, { ...alone, ...(preview ? { preview } : {}) });
      expect([preview, status, failure.error]).toEqual([preview, 400, expect.stringContaining("frases")]);
    }
    const history = await historyOf(path);
    expect([history.revisions.length, history.candidates.length]).toEqual([1, 1]);
    // the whole proposal does go together
    expect((await applied(path, { candidate: candidate.id })).document.forma).toBe("texto_corto");
  });

  it("no frena una parte por algo que el texto de ahora ya tenía mal", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const candidate = await propose(path, { cierre: "¿Cuál abrís primero?" });
    const longTitle = "Dos planillas ".repeat(10).trim();
    await changeScript({ VIDEOS: reloop.bucket } as never, id, (known) => ({ ...known!, titulo: longTitle }), {
      author: "person",
    });
    const { document } = await applied(path, { candidate: candidate.id }, [{ list: "closings", from: 0 }]);
    expect([document.titulo, document.cierre]).toEqual([longTitle, "¿Cuál abrís primero?"]);
  });

  it("no pisa lo que escribió otra pestaña mientras se elegía", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    await save(id, { titulo: "Segunda" });
    const request = await requestFor(path, { revision: 1 });
    await edit(id, { cierre: "¿Lo cambié recién?" });
    const [status, failure] = await apply<Failure>(path, request);
    expect([status, failure.conflict, failure.current?.cierre]).toEqual([409, true, "¿Lo cambié recién?"]);
    expect((await live(id)).cierre).toBe("¿Lo cambié recién?");
    expect((await apply(path, { ...request, expected: failure.version! }))[0]).toBe(200);
  });

  it("hace una sola versión con el doble clic, el reintento y dos pestañas", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    await save(id, { titulo: "Segunda" });
    const request = await requestFor(path, { revision: 1 });
    const answers = await Promise.all(Array.from({ length: 4 }, () => apply(path, request)));
    expect(answers.map(([status, answer]) => [status, answer.revision.number])).toEqual(answers.map(() => [200, 3]));
    // the answer got lost and the person kept writing: the retry does not bring the old text back again
    await edit(id, { titulo: "Sigo escribiendo" });
    const [status, repeated] = await apply(path, request);
    expect([status, repeated.revision.number, (await live(id)).titulo]).toEqual([200, 3, "Sigo escribiendo"]);

    const candidate = await propose(path, { titulo: "Propuesta" });
    const tabs = await Promise.all([
      apply(path, await requestFor(path, { candidate: candidate.id })),
      apply(path, await requestFor(path, { candidate: candidate.id })),
    ]);
    expect(tabs.map(([tabStatus]) => tabStatus).sort()).toEqual([200, 409]);
    expect((await historyOf(path)).revisions).toHaveLength(5);
  });

  it("descarta una propuesta sin crear versiones y no la deja aceptar después", async () => {
    const [, idea] = await reloop.json<Idea>("POST", "/api/ideas", { json: { title: "Planillas" }, ...asClaude });
    const path = `ideas/${idea.id}`;
    const candidate = await propose(path, { id: newContentId(), body: "Con la hora." });
    expect(await propose(path, { id: candidate.id, body: "Otra." })).toEqual(candidate);
    const request = await requestFor(path, { candidate: candidate.id });
    await send("DELETE", `/api/history/${path}/candidates/${candidate.id}`);
    expect((await apply(path, request))[0]).toBe(409);
    const history = await historyOf(path);
    expect([history.revisions.length, history.candidates]).toEqual([1, []]);
    await send("DELETE", `/api/ideas/${idea.id}`);
    expect((await reloop.bucket.list({ prefix: `history/candidates/ideas/${idea.id}/` })).objects).toEqual([]);
  });

  it("da por ordenada una idea dictada cuando se acepta una propuesta con título", async () => {
    const [, raw] = await reloop.json<Idea>("POST", "/api/ideas", { json: { raw: "lo de las planillas" } });
    expect(raw.organizedAt).toBeNull();
    const path = `ideas/${raw.id}`;
    const { id: candidate } = await propose(path, { title: "Dos planillas", body: "Con la hora." });
    const [status, answer] = await apply(path, await requestFor(path, { candidate }));
    expect([status, answer.document]).toEqual([
      200,
      expect.objectContaining({ title: "Dos planillas", raw: raw.raw, organizedAt: expect.any(String) }),
    ]);
  });

  it("vuelve a revisión si solo cambian los cierres alternativos", async () => {
    const id = nextId();
    await save(id, { cierres_extra: ["¿Cierre viejo?"] });
    await save(id, { cierres_extra: ["¿Cierre nuevo?"] });
    await edit(id, { estado: "por grabar" });
    const { document } = await applied(`scripts/${id}`, { revision: 1 });
    expect([document.cierres_extra, document.estado]).toEqual([["¿Cierre viejo?"], "en revisión"]);
  });

  it("no descarta una propuesta mientras se suma ni suma una descartada", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const { id: candidate } = await propose(path, { titulo: "Propuesto" });
    const at = `/api/history/${path}/candidates/${candidate}`;
    const request = newContentId();
    await claimCandidate(reloop.bindings, "scripts", id, candidate, request);
    expect((await reloop.json("DELETE", at))[0]).toBe(409);
    expect((await send<Candidate>("GET", at)).decision).toBeUndefined();
    await releaseCandidate(reloop.bindings, "scripts", id, candidate, request);
    expect((await reloop.json("DELETE", at))[0]).toBe(200);
    expect(await claimCandidate(reloop.bindings, "scripts", id, candidate, request)).toMatchObject({
      decision: { result: "discarded" },
    });
    expect((await apply(path, await requestFor(path, { candidate })))[0]).toBe(409);
    expect((await live(id)).titulo).toBe(script.titulo);
  });

  it("no deja descartar una propuesta que se sumó aunque se haya cortado la respuesta", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const { id: candidate } = await propose(path, { titulo: "Propuesto" });
    const at = `/api/history/${path}/candidates/${candidate}`;
    const request = newContentId();
    await claimCandidate(reloop.bindings, "scripts", id, candidate, request);
    await changeScript(reloop.bindings, id, (current) => ({ ...current!, titulo: "Propuesto" }), {
      author: "person",
      origin: "proposal",
      source: { candidate, partial: false },
      draftId: request,
    });
    expect((await reloop.json("DELETE", at))[0]).toBe(409);
    expect(await send<Candidate>("GET", at)).toMatchObject({ decision: { result: "accepted", revision: 2 } });
  });

  it("deja descartar una propuesta que no se pudo sumar", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    const { id: candidate } = await propose(path, { titulo: "Propuesto" });
    await edit(id, { cierre: "¿Y esto?" });
    expect((await apply(path, await requestFor(path, { candidate })))[0]).toBe(409);
    expect((await reloop.json("DELETE", `/api/history/${path}/candidates/${candidate}`))[0]).toBe(200);
  });

  it("conserva la primera decisión cuando dos se cruzan", async () => {
    const id = nextId();
    await save(id);
    const { id: candidate } = await propose(`scripts/${id}`, { titulo: "Propuesto" });
    const first = { result: "discarded", at: "2026-12-29T10:00:00.000Z" } as const;
    const second = { result: "accepted", revision: 2, at: "2026-12-29T10:00:01.000Z" } as const;
    let crossed = false;
    const slow = new Proxy(reloop.bucket, {
      get(target, property) {
        if (property === "put")
          return async (key: string, ...rest: [string, object?]) => {
            if (!crossed) {
              crossed = true;
              await decideCandidate(reloop.bindings, "scripts", id, candidate, first);
            }
            return await target.put(key, ...rest);
          };
        const member: unknown = Reflect.get(target, property);
        return typeof member === "function" ? member.bind(target) : member;
      },
    });
    const kept = await decideCandidate({ VIDEOS: slow } as never, "scripts", id, candidate, second);
    expect(kept?.decision).toEqual(first);
  });

  it("no guarda una propuesta vacía, mal formada o de otra versión que no existe", async () => {
    const id = nextId();
    const path = `scripts/${id}`;
    await save(id);
    for (const [change, expected] of [
      [{}, 400],
      [{ cierre: script.cierre }, 400],
      [{ partes: [] }, 400],
      [{ base: 8, cierre: "Otro" }, 404],
    ] as const) {
      const [status] = await reloop.json("POST", `/api/history/${path}/candidates`, { json: change });
      expect({ change, status }).toEqual({ change, status: expected });
    }
    expect((await historyOf(path)).candidates).toEqual([]);
  });
});

describe("Edición antes de aceptar una propuesta", () => {
  const issue =
    "ERROR: la edición modificó otra parte. POR QUÉ: el cambio es local a la propuesta elegida. CÓMO: revisá mergeContent en server/storage/apply-content.ts.";
  it("previsualiza y guarda el guion editado sin perder placa ni tomas", async () => {
    const id = nextId();
    const path = "scripts/" + id;
    await save(id);
    const { id: candidate } = await propose(path, {
      titulo: "Con fecha",
      ganchos: [{ ...script.ganchos[0], dice: "¿Cuál es la más nueva?" }],
      partes: lines("Abrí las dos.", "Compará la hora.", "Quedate con la más nueva."),
      cierre: "¿Cómo las ordenás?",
    });
    const request = await requestFor(path, { candidate }, [
      { field: "titulo", text: "Fecha & hora" },
      { list: "openings", from: 0, place: { over: 0 }, text: "¿Qué <em>fecha</em> tiene?" },
      { list: "lines", from: 0, place: { over: 0 }, text: "Mirá las dos." },
      { list: "closings", from: 0, place: { over: 0 }, text: "¿Cuál guardás?" },
    ]);
    const [status, preview] = await apply<ApplyPreview>(path, { ...request, preview: true });
    expect({ status, preview }, `${issue}`).toMatchObject({
      status: 200,
      preview: {
        content: {
          titulo: "Fecha &amp; hora",
          ganchos: [{ dice: "¿Qué <em>fecha</em> tiene?", placa: "¿Cuál?", tomas: [{ plano: "medio" }] }],
          cierre: "¿Cuál guardás?",
        },
      },
    });
    expect((await live(id)).titulo, `${issue}`).toBe(script.titulo);
    const { document, revision } = await send<Applied>("POST", "/api/history/" + path + "/apply", request);
    expect(revision.content, `${issue}`).toEqual(preview.content);
    expect(texts(document), `${issue}`).toEqual(["Mirá las dos.", "Compará la hora.", "Quedate con la más nueva."]);
  });
  it("conserva una placa explícita igual a la voz al editar la apertura de una propuesta", async () => {
    const id = nextId();
    await save(id);
    const path = "scripts/" + id;
    const placa = "Buscá la condición.";
    const dice = "Compará estos dos textos y buscá la condición del descuento.";
    const { id: candidate } = await propose(path, {
      ...script,
      ganchos: [{ dice: placa, placa }],
    });
    const request = await requestFor(path, { candidate }, [
      { list: "openings", from: 0, place: { over: 0 }, text: dice },
    ]);
    const [status, preview] = await apply<ApplyPreview>(path, { ...request, preview: true });
    const { document, revision } = await send<Applied>("POST", "/api/history/" + path + "/apply", request);
    const diagnostic =
      "ERROR: cambió la placa al editar solo la voz. POR QUÉ: son indicaciones independientes. CÓMO: revisá apply-content.ts.";
    expect(status, `${diagnostic}`).toBe(200);
    expect(preview.content, `${diagnostic}`).toMatchObject({ ganchos: [{ dice, placa }] });
    expect(document.ganchos, `${diagnostic}`).toEqual([{ dice, placa }]);
    expect(revision.content, `${diagnostic}`).toEqual(preview.content);
  });

  it("conserva los párrafos de una idea y rechaza ediciones vacías, extensas o ajenas al texto", async () => {
    const idea = await send<Idea>("POST", "/api/ideas", {
      title: "La hora",
      body: "Abrí la planilla.\n\nMirá el año.",
    });
    const path = "ideas/" + idea.id;
    const { id: candidate } = await propose(path, { title: "La fecha", body: "Abrí la carpeta.\n\nMirá el año." });
    for (const pick of [
      { field: "title", text: " " },
      { field: "title", text: "x".repeat(161) },
      { field: "tags", text: "algo" },
    ]) {
      const [status] = await apply(path, await requestFor(path, { candidate }, [pick]));
      expect(status, `${issue}`).toBe(400);
    }
    const { revision } = await applied(path, { candidate }, [
      { field: "title", text: "El mes" },
      { list: "body", from: 0, place: { over: 0 }, text: "Abrí enero." },
    ]);
    expect(revision.content, `${issue}`).toMatchObject({ title: "El mes", body: "Abrí enero.\n\nMirá el año." });
  });
});
