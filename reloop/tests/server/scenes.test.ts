// @vitest-environment node
/**
 * The scenes of a video (`/api/scenes`): the direction of the draft with the pictures the kit drew of it. A picture goes
 * by the digest of what it was drawn from, so a change only makes old the ones of the scenes it reaches and going back
 * gives them their picture again.
 */
import { encode } from "jpeg-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newContentId } from "../../web/src/comun/content-id.ts";
import type { Candidate, DocumentHistory, ProtectedPreview } from "../../web/src/comun/revisions.ts";
import type {
  BoardView,
  Direction,
  SceneImpact,
  SceneTimes,
  SceneView,
  ShownVideo,
} from "../../web/src/comun/scenes.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let vid = "";

const asClaude = { "x-reloop-author": "claude" };
const JPEG = new Uint8Array(encode({ width: 8, height: 8, data: new Uint8Array(8 * 8 * 4) }).data);
const NAMED = "la marca, el modelo y el año";
const ANSWERED = "les mandás el precio";
const MEETING = "agendás la visita";

const direction = (): Direction => ({
  cases: {
    auto: {
      concept: "El auto de una consulta",
      origin: "example",
      identified: "Cliente de ejemplo",
      values: { marca: "Audi", modelo: "A3", año: "2020", precio: "$ 45.000" },
    },
    visita: { concept: "Un turno", origin: "example", identified: "Cliente de ejemplo", values: { día: "jueves" } },
  },
  scenes: [
    {
      phrase: NAMED,
      case: "auto",
      shows: { marca: "marca", modelo: "modelo", año: "año" },
      component: "comment",
      screen: {
        name: "Cliente de ejemplo",
        channel: "instagram",
        text: "¿Cuánto sale asegurar un {marca} {modelo} {año}?",
      },
      purpose: "Identificar el auto",
      action: "Entra el comentario",
      result: "Se entiende de qué auto se habla",
    },
    {
      phrase: ANSWERED,
      case: "auto",
      component: "message",
      screen: { name: "Vos", channel: "whatsapp", state: "sent", text: "Tu {modelo} {año} sale {precio}." },
      purpose: "Mostrar la respuesta",
      action: "Sale el mensaje",
      result: "Recibe el precio",
    },
    {
      phrase: MEETING,
      case: "visita",
      component: "notice",
      screen: { name: "Agenda", channel: "web", text: "Visita el {día}" },
      purpose: "Cerrar",
      action: "Aparece el aviso",
      result: "Hay un turno",
    },
  ],
});

const timesAt = (shift = 0): SceneTimes[] => [
  { link: NAMED, start: 1, end: 4, said: 3.5, at: { marca: 1.5, modelo: 2, año: 3 }, rhythm: "original", look: "a" },
  { link: ANSWERED, start: 5 + shift, end: 7 + shift, said: 6.5 + shift, at: {}, rhythm: "original", look: "a" },
  { link: MEETING, start: 8 + shift, end: 9 + shift, said: 9 + shift, at: {}, rhythm: "original", look: "a" },
];

const sent = (shown: ShownVideo = "cut", change: Partial<Direction & { times: SceneTimes[] }> = {}) => ({
  ...direction(),
  shown,
  draftFile: "/proyecto/v1/reel.work/draft.json",
  times: timesAt(),
  ...change,
});

async function ok<Answer>(method: string, path: string, json?: object, headers = {}): Promise<Answer> {
  const [status, answer] = await reloop.json<Answer>(method, path, { ...(json ? { json } : {}), headers });
  expect({ status, answer }).toMatchObject({ status: 200 });
  return answer;
}
const upload = (body: object) => ok<BoardView>("PUT", `/api/scenes/${vid}`, body, asClaude);
const read = () => ok<BoardView>("GET", `/api/scenes/${vid}`);
const edit = (change: object) => ok<BoardView>("PATCH", `/api/scenes/${vid}`, change);
const sceneOf = (board: BoardView, link: string): SceneView => board.views.find((view) => view.link === link)!;
const putPreview = (link: string, key: string, body: BodyInit = JPEG) =>
  reloop.request("PUT", `/api/scenes/${vid}/previews/${key}?link=${encodeURIComponent(link)}`, {
    body,
    headers: asClaude,
  });
/** Draws what is missing, as `reloop.py scenes pull`. @returns the scenes it drew. */
async function drawMissing(): Promise<string[]> {
  const missing = (await read()).views.filter(({ preview }) => !preview || preview.changed.length);
  for (const { link, key } of missing) expect((await putPreview(link, key)).status).toBe(200);
  return missing.map(({ link }) => link);
}
const outdated = (board: BoardView) =>
  Object.fromEntries(
    board.views.flatMap(({ link, preview }) => (preview?.changed.length ? [[link, preview.changed] as const] : [])),
  );
const undo = async (board: BoardView) =>
  await ok("POST", `/api/history/scenes/${vid}/apply`, {
    request: newContentId(),
    expected: board.version,
    source: { revision: board.undo },
  });

beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});
beforeEach(async () => {
  vid = await addVideo(reloop);
});

describe("the scenes of a video", () => {
  it("keeps a scene board outside the preferences of ideas and scripts", async () => {
    await upload(sent("cut"));
    const path = `/api/preferences/scenes/${vid}`;
    expect((await reloop.json("GET", path))[0]).toBe(404);
    expect((await reloop.json("PUT", `${path}/owner`, { json: { owner: "ana" }, headers: asClaude }))[0]).toBe(404);
  });

  it("come with the draft, in the order they are heard, and the video says it has them", async () => {
    const { scenes } = direction();
    const board = await upload(sent("cut", { scenes: [scenes[2]!, scenes[0]!, scenes[1]!] }));
    expect(board.views.map(({ link, heard, preview }) => ({ link, heard, preview }))).toEqual([
      { link: NAMED, heard: { from: 1, to: 3.5 }, preview: null },
      { link: ANSWERED, heard: { from: 5, to: 6.5 }, preview: null },
      { link: MEETING, heard: { from: 8, to: 9 }, preview: null },
    ]);
    expect(board.undo).toBeNull();
    expect(await ok("GET", `/api/meta/${vid}`)).toMatchObject({ hasScenes: true });
  });

  it("a video without them answers how to add them", async () => {
    const [status, answer] = await reloop.json<{ error: string }>("GET", `/api/scenes/${vid}`);
    expect(status).toBe(404);
    expect(answer.error).toContain("--scenes");
  });

  it("refuses a draft that contradicts itself and saves nothing", async () => {
    const twice = direction();
    twice.scenes[1]!.phrase = NAMED;
    const unknown = direction();
    unknown.scenes[0]!.screen!.text = "Un {color}";
    const wrong: [object, string][] = [
      [{ ...sent(), ...twice }, NAMED],
      [{ ...sent(), ...unknown }, "{color}"],
      [{ ...sent(), times: timesAt().slice(1) }, NAMED],
      [{ ...sent(), times: timesAt().map((time) => ({ ...time, rhythm: "" })) }, NAMED],
      [{ ...sent(), scenes: [] }, "escenas"],
      [{ ...sent(), shown: "otro" }, "final"],
    ];
    for (const [body, said] of wrong) {
      const [status, { error }] = await reloop.json<{ error: string }>("PUT", `/api/scenes/${vid}`, { json: body });
      expect({ status, error }).toEqual({ status: 400, error: expect.stringContaining(said) });
    }
    expect((await reloop.request("GET", `/api/scenes/${vid}`)).status).toBe(404);
  });

  it("the phone cannot upload them", async () => {
    const headers = { "x-phone-door": "1" };
    const [status] = await reloop.json("PUT", `/api/scenes/${vid}`, { json: sent(), headers });
    expect(status).toBe(403);
  });
});

describe("a preview", () => {
  it("rechaza una carga interrumpida sin dar por vigente la vista ni perder la anterior", async () => {
    const first = await upload(sent());
    const { key } = sceneOf(first, NAMED);
    for (const partial of [JPEG.slice(0, 2), JPEG.slice(0, -2), new Uint8Array([255, 216, 255, 217])]) {
      expect((await putPreview(NAMED, key, partial)).status).toBe(400);
      expect(sceneOf(await read(), NAMED).preview).toBeNull();
    }
    expect((await putPreview(NAMED, key)).status).toBe(200);
    const restored = sceneOf(await read(), NAMED).preview;
    expect(restored?.changed).toEqual([]);
    expect((await putPreview(NAMED, key, JPEG.slice(0, 30))).status).toBe(400);
    expect(sceneOf(await read(), NAMED).preview).toEqual(restored);
    const saved = await reloop.request("GET", `/api/scenes/${vid}/previews/${key}`);
    expect(new Uint8Array(await saved.arrayBuffer())).toEqual(JPEG);
  });

  it("is served with the name of what it was drawn from, and one of another picture is refused", async () => {
    const board = await upload(sent());
    const { key } = sceneOf(board, NAMED);
    expect((await putPreview(NAMED, key)).status).toBe(200);
    const served = await reloop.request("GET", `/api/scenes/${vid}/previews/${key}`);
    expect(served.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(JPEG);
    expect((await putPreview(ANSWERED, key)).status).toBe(409);
    expect((await putPreview(NAMED, key, "<svg/>")).status).toBe(400);
    expect(sceneOf(await read(), ANSWERED).preview).toBeNull();
  });

  it("changing a channel and undoing it recovers the first picture, and the other scenes never lose theirs", async () => {
    const first = await upload(sent());
    expect(await drawMissing()).toHaveLength(3);
    const before = await read();

    const changed = await edit({ version: before.version, link: NAMED, component: "message", channel: "whatsapp" });
    expect(sceneOf(changed, NAMED).scene.screen).toMatchObject({
      channel: "whatsapp",
      text: before.scenes[0]!.screen!.text,
    });
    expect(outdated(changed)).toEqual({ [NAMED]: ["screen"] });
    expect(await drawMissing()).toEqual([NAMED]);

    await undo(await read());
    const back = await read();
    expect(back.scenes).toEqual(first.scenes);
    expect(back.cases).toEqual(first.cases);
    expect(back.views).toEqual(before.views);
    // nothing to draw again, and nothing twice
    expect(await drawMissing()).toEqual([]);
    expect((await reloop.request("GET", `/api/history/scenes/${vid}/now/figures`)).status).toBe(400);
    const { revisions } = await ok<DocumentHistory>("GET", `/api/history/scenes/${vid}`);
    expect(revisions.map(({ origin }) => origin)).toEqual(["restore", "edit", "edit"]);
  });

  it("changing a datum reaches every scene that shows it, after seeing which ones", async () => {
    await upload(sent());
    await drawMissing();
    const { version } = await read();
    const change = { version, case: "auto", field: "año", value: "2021" };
    const [status, refused] = await reloop.json<{ scenes: string[] }>("PATCH", `/api/scenes/${vid}`, {
      json: { ...change, links: [NAMED] },
    });
    expect({ status, scenes: refused.scenes }).toEqual({ status: 409, scenes: [NAMED, ANSWERED] });
    const changed = await edit({ ...change, links: [NAMED, ANSWERED] });
    expect(outdated(changed)).toEqual({ [NAMED]: ["data"], [ANSWERED]: ["data"] });
  });

  it("a datum that only one scene writes leaves the other ones of its case as they are", async () => {
    await upload(sent());
    await drawMissing();
    const { version } = await read();
    const changed = await edit({ version, case: "auto", field: "precio", value: "$ 50.000", links: [ANSWERED] });
    expect(outdated(changed)).toEqual({ [ANSWERED]: ["data"] });
  });

  it("a new voice makes old the pictures of the phrases that moved, and coming back to a channel does not hide it", async () => {
    await upload(sent());
    await drawMissing();
    const moved = await upload(sent("cut", { times: timesAt(0.4) }));
    expect(outdated(moved)).toEqual({ [ANSWERED]: ["time"], [MEETING]: ["time"] });
    expect(moved.views.map(({ otherVoice }) => otherVoice)).toEqual([false, true, true]);
    // the uploaded video still says it where it did
    expect(sceneOf(moved, ANSWERED).heard?.from).toBe(5);

    await edit({ version: moved.version, link: ANSWERED, channel: "instagram" });
    await undo(await read());
    expect(outdated(await read())).toEqual({ [ANSWERED]: ["time"], [MEETING]: ["time"] });
    expect(await drawMissing()).toEqual([ANSWERED, MEETING]);
    expect(outdated(await read())).toEqual({});
  });

  it("un cambio de ritmo dentro de la frase invalida solo esa vista y se puede deshacer", async () => {
    await upload(sent());
    await drawMissing();
    const before = await read();
    const times = timesAt().map((time) => (time.link === NAMED ? { ...time, rhythm: "pausa" } : time));
    const changed = await upload(sent("cut", { times }));
    expect(outdated(changed)).toEqual({ [NAMED]: ["time"] });
    expect(changed.views.map(({ otherVoice }) => otherVoice)).toEqual([true, false, false]);
    await edit({ version: changed.version, link: NAMED, channel: "tiktok" });
    await undo(await read());
    expect(await drawMissing()).toEqual([NAMED]);
    expect((await upload(sent())).views).toEqual(before.views);
    expect(await drawMissing()).toEqual([]);
  });

  it("another title or style makes it old, and a note for the editor does not", async () => {
    await upload(sent());
    await drawMissing();
    const look = await upload(sent("cut", { times: timesAt().map((time) => ({ ...time, look: "b" })) }));
    expect(Object.values(outdated(look))).toEqual([["look"], ["look"], ["look"]]);
    await upload(sent());
    const { id } = await ok<Candidate>(
      "POST",
      `/api/history/scenes/${vid}/candidates`,
      { scenes: direction().scenes.map((scene) => ({ ...scene, purpose: "Otro motivo" })) },
      asClaude,
    );
    const source = { candidate: id };
    await ok("POST", `/api/history/scenes/${vid}/apply`, {
      request: newContentId(),
      expected: (await read()).version,
      source,
    });
    const board = await read();
    expect(board.scenes[0]!.purpose).toBe("Otro motivo");
    expect(outdated(board)).toEqual({});
  });
});

describe("the final video", () => {
  it("says which scenes it still shows as they were", async () => {
    const board = await upload(sent("render"));
    expect(board.views.some(({ outOfVideo }) => outOfVideo)).toBe(false);
    const changed = await edit({ version: board.version, link: NAMED, channel: "tiktok" });
    expect(changed.views.filter(({ outOfVideo }) => outOfVideo).map(({ link }) => link)).toEqual([NAMED]);
    await undo(changed);
    expect((await read()).views.some(({ outOfVideo }) => outOfVideo)).toBe(false);
  });

  it("a cut has no scenes to be behind", async () => {
    const board = await upload(sent("cut"));
    const changed = await edit({ version: board.version, link: NAMED, channel: "tiktok" });
    expect(changed.views.some(({ outOfVideo }) => outOfVideo)).toBe(false);
  });
});

/** A change that has to be refused and leave everything as it was. */
const refuse = async (change: object) => {
  const before = await read();
  const [status, { error }] = await reloop.json<{ error: string }>("PATCH", `/api/scenes/${vid}`, {
    json: { version: before.version, ...change },
  });
  expect(await read()).toEqual(before);
  return { status, error };
};

describe("what a visual change cannot touch", () => {
  it("the data of the case stay in the text", async () => {
    await upload(sent());
    expect(await refuse({ link: NAMED, text: "¿Cuánto sale un {marca} {modelo} 2019?" })).toEqual({
      status: 400,
      error: expect.stringContaining("{año}"),
    });
    expect(await refuse({ link: NAMED, text: "{marca} {modelo} {año} {color}" })).toMatchObject({ status: 400 });
    expect(await refuse({ link: NAMED, text: "  " })).toMatchObject({ status: 400 });
    const { version } = await read();
    const changed = await edit({ version, link: NAMED, text: "Hola, tengo un {marca} {modelo} {año}" });
    expect(outdated(changed)).toEqual({});
    expect(sceneOf(changed, NAMED).scene.screen!.text).toBe("Hola, tengo un {marca} {modelo} {año}");
  });

  it("keeps line breaks on reopening without relaxing the placeholders or length", async () => {
    const { version } = await upload(sent());
    const text = "¿Cuánto sale?\n\n\n{marca} {modelo}\n{año}";
    await edit({ version, link: NAMED, text: text.replaceAll("\n", "\r\n") });
    expect(sceneOf(await read(), NAMED).scene.screen!.text).toBe(text);
    expect(await refuse({ link: NAMED, text: text + "x".repeat(500) })).toMatchObject({ status: 400 });
    expect(await refuse({ link: NAMED, text: text.replace("{año}", "2022") })).toMatchObject({ status: 400 });
  });

  it("a channel or a piece that does not exist, or a scene that is not there", async () => {
    await upload(sent());
    expect(await refuse({ link: NAMED, channel: "fax" })).toMatchObject({ status: 400 });
    expect(await refuse({ link: NAMED, component: "form" })).toMatchObject({ status: 400 });
    expect(await refuse({ link: "otra frase", channel: "tiktok" })).toMatchObject({ status: 404 });
  });

  it("a protected datum is named before anything changes, for the person and for Claude", async () => {
    const { version } = await upload(sent());
    await ok("POST", `/api/history/scenes/${vid}/protections`, {
      id: newContentId(),
      mode: "words",
      field: "value-auto.año",
      quote: "2020",
    });
    const links = [NAMED, ANSWERED];
    const refused = await refuse({ case: "auto", field: "año", value: "2021", links });
    expect(refused).toEqual({ status: 423, error: expect.stringContaining("2020") });
    const [status] = await reloop.json("POST", `/api/history/scenes/${vid}/candidates`, {
      json: {
        cases: {
          ...direction().cases,
          auto: { ...direction().cases.auto, values: { ...direction().cases.auto!.values, año: "2021" } },
        },
      },
      headers: asClaude,
    });
    expect(status).toBe(423);
    // how it is shown can still change
    await edit({ version, link: NAMED, channel: "tiktok" });
  });

  it("a page that was looking at older scenes does not write over the new ones", async () => {
    const { version } = await upload(sent());
    await edit({ version, link: NAMED, channel: "tiktok" });
    const [status] = await reloop.json("PATCH", `/api/scenes/${vid}`, {
      json: { version, link: NAMED, channel: "web" },
    });
    expect(status).toBe(409);
    expect(sceneOf(await read(), NAMED).scene.screen!.channel).toBe("tiktok");
  });

  it("another draft does not replace what was decided on the page", async () => {
    const { version } = await upload(sent());
    await edit({ version, link: NAMED, channel: "tiktok" });
    const [status, { error }] = await reloop.json<{ error: string }>("PUT", `/api/scenes/${vid}`, { json: sent() });
    expect({ status, error }).toEqual({ status: 409, error: expect.stringContaining("scenes pull") });
  });
});

describe("a proposal", () => {
  it("lets in the new words of a message without its channel", async () => {
    await upload(sent());
    await drawMissing();
    const [first, ...others] = direction().scenes;
    const words = "Hola! ¿Cuánto me saldría asegurar un {marca} {modelo} {año}?";
    const proposed = {
      ...first!,
      component: "message",
      screen: { ...first!.screen, channel: "whatsapp", text: words },
    };
    const candidate = await ok<Candidate>(
      "POST",
      `/api/history/scenes/${vid}/candidates`,
      { scenes: [proposed, ...others] },
      asClaude,
    );
    const { version } = await read();
    await ok("POST", `/api/history/scenes/${vid}/apply`, {
      request: newContentId(),
      expected: version,
      source: { candidate: candidate.id },
      picks: [{ field: `scene:${NAMED}:screen.text` }],
    });
    const board = await read();
    expect(board.scenes[0]).toEqual({ ...first, screen: { ...first!.screen, text: words } });
    expect(board.cases).toEqual(direction().cases);
    expect(outdated(board)).toEqual({ [NAMED]: ["screen"] });
  });

  it("predicts only the selected changes, including shared data and reusable pictures", async () => {
    const form = "completás la ficha";
    const { cases, scenes } = direction();
    scenes[1]!.component = "quote";
    scenes.push({ phrase: form, component: "form", case: "auto", shows: { año: "año" } });
    await upload(
      sent("render", {
        scenes,
        times: [...timesAt(), { link: form, start: 4, end: 5, said: 5, at: {}, rhythm: "original", look: "a" }],
      }),
    );
    await drawMissing();
    const before = await read();
    cases.auto!.values.año = "2021";
    cases.auto!.values.precio = "$ 46.000";
    scenes[2]!.screen!.channel = "email";
    const candidate = await ok<Candidate>("POST", `/api/history/scenes/${vid}/candidates`, { cases, scenes }, asClaude);
    const request = {
      request: newContentId(),
      expected: before.version,
      source: { candidate: candidate.id },
      picks: [{ field: "value:auto:año" }, { field: "value:auto:precio" }],
    };
    const path = `/api/history/scenes/${vid}/apply`;
    const preview = await ok<ProtectedPreview>("POST", path, { ...request, preview: true });
    expect(preview.impact).toEqual([
      { link: NAMED, state: "stale", fields: ["año"] },
      { link: form, state: "stale", fields: ["año"] },
      { link: ANSWERED, state: "stale", fields: ["año", "precio"] },
    ]);
    expect(await read()).toEqual(before);
    await ok("POST", path, request);
    await drawMissing();
    const changed = await read();
    const restore = await ok<ProtectedPreview>("POST", path, {
      request: newContentId(),
      expected: changed.version,
      source: { revision: 1 },
      preview: true,
    });
    expect(restore.impact).toEqual([
      { link: NAMED, state: "ready", fields: ["año"] },
      { link: form, state: "ready", fields: ["año"] },
      { link: ANSWERED, state: "ready", fields: ["año", "precio"] },
    ]);
    expect(await read()).toEqual(changed);
  });

  it("a lock added after a proposal still protects the shared value when reviewing and saving", async () => {
    const { version } = await upload(sent());
    const { cases } = direction();
    cases.auto!.values.año = "2022";
    const path = `/api/history/scenes/${vid}`;
    const candidate = await ok<Candidate>("POST", path + "/candidates", { cases }, asClaude);
    const id = newContentId();
    await ok("POST", path + "/protections", { id, mode: "words", field: "value-auto.año", quote: "2020" });
    const request = { request: newContentId(), expected: version, source: { candidate: candidate.id } };
    const preview = await ok<ProtectedPreview>("POST", path + "/apply", { ...request, preview: true });
    expect(preview.broken.map((one) => one.id)).toEqual([id]);
    expect(preview.impact).toEqual([
      { link: NAMED, state: "missing", fields: ["año"] },
      { link: ANSWERED, state: "missing", fields: ["año"] },
    ]);
    expect((await reloop.json("POST", path + "/apply", { json: request }))[0]).toBe(423);
    const trial = await ok<SceneImpact[]>("POST", `/api/scenes/${vid}/impact`, {
      link: NAMED,
      version,
      component: "message",
      channel: "whatsapp",
    });
    expect(trial).toEqual([{ link: NAMED, state: "missing", fields: [] }]);
    expect((await read()).cases).toEqual(direction().cases);
  });

  it("a part that leaves a scene without its phrase is refused", async () => {
    await upload(sent());
    const added = { ...direction().scenes[2]!, phrase: "otra frase" };
    const candidate = await ok<Candidate>(
      "POST",
      `/api/history/scenes/${vid}/candidates`,
      { scenes: [...direction().scenes, added] },
      asClaude,
    );
    const { version } = await read();
    const [status] = await reloop.json("POST", `/api/history/scenes/${vid}/apply`, {
      json: {
        request: newContentId(),
        expected: version,
        source: { candidate: candidate.id },
        picks: [{ field: "scenes" }],
      },
    });
    expect(status).toBe(400);
    expect((await read()).scenes).toHaveLength(3);
  });
});

it("a video deleted for good leaves no scenes, pictures nor versions", async () => {
  await upload(sent());
  await drawMissing();
  const keys = async () => {
    const all: string[] = [];
    for (const prefix of ["scenes/", "scene-previews/", "history/"])
      all.push(
        ...(await reloop.bucket.list({ prefix })).objects.map(({ key }) => key).filter((key) => key.includes(vid)),
      );
    return all;
  };
  expect(await keys()).toHaveLength(5);
  await ok("POST", "/api/videos/bulk", { vids: [vid], action: "delete" });
  expect(await keys()).toHaveLength(5);
  await ok("POST", "/api/videos/bulk", { vids: [vid], action: "purge" });
  expect(await keys()).toEqual([]);
});
