// @vitest-environment node
/** A preference applies only where the person said, a rule is kept once and a suggestion changes nothing by itself. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DocumentPreferences, SavedPreference } from "../../web/src/comun/preferences.ts";
import type { DocumentHistory } from "../../web/src/comun/revisions.ts";
import type { Idea } from "../../web/src/server/storage/ideas.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(() => reloop.stop());

type Failure = { error: string };
const asClaude = { headers: { "x-reloop-author": "claude" } };
const issue =
  "ERROR: una preferencia no vale donde la persona dijo. POR QUÉ: lo de un proyecto no puede cambiar otro. CÓMO: revisá " +
  "server/storage/preferences.ts y comun/preferences.ts.";
let count = 0;
const newId = () => `eeeeeeee${String(count++).padStart(4, "0")}`;

async function ok<Answer>(method: string, path: string, json?: object, options: object = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), ...options });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const scriptPath = (id: string) => `/api/preproduction/scripts/${id}`;
const pathOf = (id: string, kind = "scripts") => `/api/preferences/${kind}/${id}`;
const read = (id: string, kind?: string) => ok<DocumentPreferences>("GET", pathOf(id, kind));
const texts = async (id: string, kind?: string) => (await read(id, kind)).preferences.map(({ text }) => text);
const save = async (id: string, sent: object, kind?: string) =>
  ok<SavedPreference>("POST", pathOf(id, kind), { id: newId(), expectedOwner: (await read(id, kind)).owner, ...sent });
const refused = (id: string, sent: object, options: object = {}) =>
  reloop.json<Failure>("POST", pathOf(id), { json: { id: newId(), expectedOwner: null, ...sent }, ...options });

const draftOf = (line: string) => ({
  titulo: "Turnos",
  ganchos: [{ dice: "¿Se te vacía la agenda?" }],
  partes: [{ texto: line }],
});
/** A script that Claude wrote, for someone when it is said. */
async function newScript(owner?: string, line = "Podés utilizar la agenda."): Promise<string> {
  const id = `20261229-15${String(count++).padStart(4, "0")}`;
  await ok("PUT", scriptPath(id), draftOf(line), asClaude);
  if (owner) await ok("PUT", `${pathOf(id)}/owner`, { owner }, asClaude);
  return id;
}
/** The person writes over the line, as the page does. */
async function rewrite(id: string, line: string): Promise<void> {
  const { editado } = await ok<Script>("GET", scriptPath(id));
  await ok("POST", scriptPath(id), { partes: [line], editado_base: editado });
}
const corrected = async (owner?: string) => {
  const id = await newScript(owner);
  await rewrite(id, "Podés usar la agenda.");
  return id;
};
const RULE = "Usá «usar» en lugar de «utilizar».";

/** The rules that go with a request about those scripts. */
const contextOf = async (...scripts: string[]) => {
  const sent = { projectId: "project:aa11223344556677", request: "Prepará un reel", kind: "freeform", mode: "manual" };
  const resources = scripts.map((id) => `script:${id}`);
  const job = `/api/production/jobs/ab${String(count++).padStart(14, "0")}`;
  return (await ok<{ context: { preferences: string[] } }>("PUT", job, { ...sent, resources })).context.preferences;
};

describe("a confirmed preference", () => {
  it("applies to its project and leaves the other one as it was", async () => {
    const [south, sameSouth, north, other] = [
      await newScript("ana/sur"),
      await newScript("ana/sur"),
      await newScript("ana/norte"),
      await newScript("bruno"),
    ];
    const before = [await read(north), await read(other)];
    await save(south, { text: "Contalo en primera persona.", scope: "project" });
    expect([await texts(south), await texts(sameSouth)], `${issue}`).toEqual([
      ["Contalo en primera persona."],
      ["Contalo en primera persona."],
    ]);
    expect([await read(north), await read(other)], `${issue}`).toEqual(before);
  });

  it("says the narrowest first, and the document one is only there", async () => {
    const [first, second] = [await newScript("carla/sur"), await newScript("carla/norte")];
    await save(first, { text: "Sin música.", scope: "profile" });
    await save(first, { text: "Más corto.", scope: "project" });
    await save(first, { text: "Empezá por el error.", scope: "document" });
    expect(await texts(first), `${issue}`).toEqual(["Empezá por el error.", "Más corto.", "Sin música."]);
    expect(await texts(second), `${issue}`).toEqual(["Sin música."]);
    const next = await ok<DocumentPreferences>("GET", "/api/preferences?owner=carla/sur", undefined, asClaude);
    expect(
      next.preferences.map(({ text }) => text),
      `${issue}`,
    ).toEqual(["Más corto.", "Sin música."]);
  });

  it("a rule that already applies is not added again, wherever it is", async () => {
    const id = await newScript("dana/sur");
    await save(id, { text: "Más corto.", scope: "profile" });
    const again = await save(id, { text: "  más CORTO ", scope: "project" });
    expect(again.existing, `${issue}`).toEqual({ text: "Más corto.", scope: "profile" });
    expect(again.preferences, `${issue}`).toHaveLength(1);
    const production = `/api/production/preferences/${"ab".repeat(8)}`;
    await ok("PUT", production, { text: "Usá subtítulos grandes", source: "Lo dijo en un pedido" });
    const always = await save(id, { text: "Usá subtítulos grandes.", scope: "document" });
    expect(always.existing, `${issue}`).toEqual({ text: "Usá subtítulos grandes", scope: "everywhere" });
    expect(always, `${issue}`).toMatchObject({ everywhere: ["Usá subtítulos grandes"], preferences: [{}] });
    await ok("DELETE", production);
  });

  it("the same request sent twice, or two at once, is kept once", async () => {
    const id = await newScript("eva");
    const sent = { id: newId(), text: "Sin música.", scope: "profile", expectedOwner: "eva" };
    await Promise.all([ok("POST", pathOf(id), sent), ok("POST", pathOf(id), sent)]);
    await Promise.all([
      save(id, { text: "Más corto.", scope: "profile" }),
      save(id, { text: "Más corto", scope: "profile" }),
    ]);
    expect((await texts(id)).sort(), `${issue}`).toHaveLength(2);
  });

  it("is taken off, and put back the same", async () => {
    const id = await newScript("fede/sur");
    const { preferences } = await save(id, { text: "Más corto.", scope: "project" });
    const { id: preference } = preferences[0]!;
    // another project cannot take it off
    const elsewhere = await newScript("fede/norte");
    expect((await reloop.json("DELETE", `${pathOf(elsewhere)}/${preference}`))[0], `${issue}`).toBe(404);
    expect((await ok<DocumentPreferences>("DELETE", `${pathOf(id)}/${preference}`)).preferences, `${issue}`).toEqual(
      [],
    );
    expect((await reloop.json("DELETE", `${pathOf(id)}/${preference}`))[0]).toBe(404);
    await save(id, { id: preference, text: "Más corto.", scope: "project" });
    expect(await texts(id), `${issue}`).toEqual(["Más corto."]);
  });

  it("never moves a preference when its document changes projects before saving or undoing", async () => {
    const id = await newScript("luz/sur");
    const other = await newScript("luz/sur");
    const draft = { id: newId(), text: "Solo en el sur.", scope: "project", expectedOwner: "luz/sur" };
    await save(id, draft);
    await ok("DELETE", `${pathOf(id)}/${draft.id}`);

    await ok("PUT", `${pathOf(id)}/owner`, { owner: "luz/norte" });
    expect((await refused(id, draft))[0], `${issue}`).toBe(409);
    expect((await refused(id, { ...draft, owner: "luz/sur" }))[0], `${issue}`).toBe(409);
    expect(await read(id), `${issue}`).toMatchObject({ owner: "luz/norte", preferences: [] });
    expect(await texts(other), `${issue}`).toEqual([]);

    await ok("PUT", `${pathOf(id)}/owner`, { owner: "luz/sur" });
    await save(id, draft);
    expect(await texts(other), `${issue}`).toEqual([draft.text]);
  });

  it("changes no text and makes no version", async () => {
    const id = await newScript("gina");
    const state = async () => [
      await ok<Script>("GET", scriptPath(id)),
      await ok<DocumentHistory>("GET", `/api/history/scripts/${id}`),
    ];
    const before = await state();
    await save(id, { text: "Más corto.", scope: "profile" });
    expect(await state(), `${issue}`).toEqual(before);
  });

  it("a request about only that text takes its rules, and one about two texts takes none", async () => {
    const [south, north] = [await newScript("nora/sur"), await newScript("nora/norte")];
    await save(south, { text: "Más corto.", scope: "project" });
    expect([await contextOf(south), await contextOf(north), await contextOf(south, north)], `${issue}`).toEqual([
      ["Más corto."],
      [],
      [],
    ]);
  });

  it("goes away with its document, and the ones of the project stay", async () => {
    const { id } = await ok<Idea>("POST", "/api/ideas", { title: "Turnos", body: "Mirá la agenda." });
    const other = await newScript("olga/sur");
    await save(id, { text: "Más corto.", scope: "project", owner: "olga/sur" }, "ideas");
    await save(id, { text: "Sin música.", scope: "document" }, "ideas");
    await ok("DELETE", `/api/ideas/${id}`);
    const stored = await (await reloop.bucket.get("preferences/confirmed.json"))!.text();
    expect(stored.includes(id), `${issue}`).toBe(false);
    expect(await texts(other), `${issue}`).toEqual(["Más corto."]);
  });

  it.each([
    ["a missing owner check", { text: "Más corto.", scope: "document", expectedOwner: undefined }],
    ["an empty one", { text: "  ", scope: "document" }],
    ["a long one", { text: "a".repeat(201), scope: "document" }],
    ["one without a reach", { text: "Más corto." }],
    ["a project nobody named", { text: "Más corto.", scope: "project" }],
    ["a name with a path", { text: "Más corto.", scope: "project", owner: "../ana" }],
    ["a project that is only a profile", { text: "Más corto.", scope: "project", owner: "ana" }],
  ])("refuses %s and keeps nothing", async (_name, sent) => {
    const id = await newScript();
    const before = await read(id);
    expect((await refused(id, sent))[0]).toBe(400);
    expect(await read(id), `${issue}`).toEqual(before);
  });

  it("only the person decides, and what they say about whose it is stays", async () => {
    const id = await newScript("hugo/sur");
    const { preferences } = await save(id, { text: "Más corto.", scope: "project" });
    expect((await refused(id, { text: "Sin música.", scope: "profile" }, asClaude))[0], `${issue}`).toBe(403);
    expect((await reloop.json("DELETE", `${pathOf(id)}/${preferences[0]!.id}`, asClaude))[0], `${issue}`).toBe(403);
    const no = { json: { key: "rule:x", ignored: true }, ...asClaude };
    expect((await reloop.json("PUT", `${pathOf(id)}/ignored`, no))[0], `${issue}`).toBe(403);
    await ok("PUT", `${pathOf(id)}/owner`, { owner: "hugo/norte" });
    await ok("PUT", `${pathOf(id)}/owner`, { owner: "hugo/sur" }, asClaude);
    expect(await read(id), `${issue}`).toMatchObject({ owner: "hugo/norte", preferences: [] });
  });
});

describe("a repeated correction", () => {
  it("is explained in its project, saved with its origin and not suggested in another one", async () => {
    const [first] = [await corrected("ines/sur"), await corrected("ines/sur")];
    expect((await read(first!)).suggestions, `${issue}`).toEqual([]);
    const third = await corrected("ines/sur");
    const { suggestions, preferences } = await read(third);
    expect(preferences, `${issue}`).toEqual([]);
    expect(suggestions, `${issue}`).toMatchObject([
      { text: RULE, scope: "project", target: "ines/sur", times: 3, documents: 3 },
    ]);
    expect(suggestions[0]!.examples[0], `${issue}`).toMatchObject({ title: "Turnos", text: "Podés usar la agenda." });
    const north = await newScript("ines/norte");
    expect((await read(north)).suggestions, `${issue}`).toEqual([]);
    const { text, scope, key } = suggestions[0]!;
    const saved = await save(third, { text, scope, key });
    expect(saved, `${issue}`).toMatchObject({
      suggestions: [],
      preferences: [{ text, from: { times: 3, documents: 3 } }],
    });
    expect(await texts(north), `${issue}`).toEqual([]);
  });

  it("ignoring it adds no rule and it does not come back, unless it is undone", async () => {
    const [id] = [await corrected("juan"), await corrected("juan"), await corrected("juan")];
    const { suggestions } = await read(id!);
    const { key } = suggestions[0]!;
    const ignored = await ok<DocumentPreferences>("PUT", `${pathOf(id!)}/ignored`, { key, ignored: true });
    expect(ignored, `${issue}`).toMatchObject({ preferences: [], suggestions: [] });
    await corrected("juan");
    expect(await read(id!), `${issue}`).toMatchObject({ preferences: [], suggestions: [] });
    const back = await ok<DocumentPreferences>("PUT", `${pathOf(id!)}/ignored`, { key, ignored: false });
    expect(back.suggestions, `${issue}`).toMatchObject([{ key, times: 4 }]);
    expect((await reloop.json("PUT", `${pathOf(id!)}/ignored`, { json: { key: "words:x>y", ignored: true } }))[0]).toBe(
      404,
    );
  });

  it("without a name it only looks at the open text, and never says whose the others are", async () => {
    const [id] = [await corrected(), await corrected(), await corrected()];
    expect(await read(id!), `${issue}`).toMatchObject({ owner: null, suggestions: [] });
  });

  it("what Faro writes corrects nothing, and what the person asks for does", async () => {
    const id = await newScript("lola");
    const others = [await newScript("lola"), await newScript("lola")];
    for (const script of [id, ...others])
      await ok("PUT", scriptPath(script), draftOf("Podés usar la agenda."), asClaude);
    expect((await read(id)).suggestions, `${issue}`).toEqual([]);
    for (const text of ["Más corto", "más corto.", "¿Va?", "Hacelo más corto"])
      await ok("POST", `${scriptPath(id)}/chat`, { id: newId(), text, provider: "claude" });
    expect((await read(id)).suggestions, `${issue}`).toMatchObject([
      { text: "Hacelo más corto", scope: "document", times: 3 },
    ]);
  });

  it("reads ideas and scripts of the same person together", async () => {
    const [script] = [await corrected("mora"), await corrected("mora")];
    const idea = await ok<Idea>("POST", "/api/ideas", { title: "Turnos", body: "Podés utilizar la agenda." }, asClaude);
    await ok("PUT", `${pathOf(idea.id, "ideas")}/owner`, { owner: "mora" }, asClaude);
    await ok("PATCH", `/api/ideas/${idea.id}`, { body: "Podés usar la agenda.", version: idea.draft?.id ?? "" });
    for (const [id, kind] of [
      [script!, "scripts"],
      [idea.id, "ideas"],
    ] as const)
      expect((await read(id, kind)).suggestions, `${issue}`).toMatchObject([{ text: RULE, times: 3 }]);
  });
});
