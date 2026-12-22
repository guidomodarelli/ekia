// @vitest-environment node
/** The review of a video: its meta, comments, replies, the feedback Claude reads, «Claude revisa primero» and dictation. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let vid: string;

type Comment = {
  id: string;
  name: string;
  text: string;
  t: number;
  out: number | null;
  color: string;
  resolved: boolean;
  replies: unknown[];
};
type Meta = {
  vid: string;
  title: string;
  author: string;
  status: string | null;
  skill: string | null;
  views: number;
  comments: Comment[];
  settings?: object;
};

beforeAll(async () => {
  reloop = await startTestServer({ LOCAL_MODE: "1", OWNER_NAME: "Guido" });
  vid = await addVideo(reloop);
});
afterAll(() => reloop.stop());

describe("meta", () => {
  it("reads it, and says when the video does not exist", async () => {
    const [status, meta] = await reloop.json<Meta>("GET", `/api/meta/${vid}`);
    expect([status, meta.vid, meta.title, meta.author]).toEqual([200, vid, "Video de prueba", "Guido"]);
    expect(await reloop.json("GET", "/api/meta/0123456789")).toEqual([404, { error: "no existe" }]);
  });

  it("changes the title, skill, status and settings", async () => {
    const [status, meta] = await reloop.json<Meta>("PATCH", `/api/meta/${vid}`, {
      json: { title: "Nuevo", skill: "reel", status: "review", settings: { tx: false } },
    });
    expect([status, meta.title, meta.skill, meta.status, meta.settings]).toEqual([
      200,
      "Nuevo",
      "reel",
      "review",
      { tx: false, com: true, dl: true },
    ]);
  });

  it("refuses an unknown status and a body that is not JSON", async () => {
    expect(await reloop.json("PATCH", `/api/meta/${vid}`, { json: { status: "volando" } })).toEqual([
      400,
      { error: "Estado desconocido «volando»: puede ser review, redo, rejected, approved" },
    ]);
    expect(
      await reloop.json("PATCH", `/api/meta/${vid}`, { body: "nope", headers: { "content-type": "application/json" } }),
    ).toEqual([400, { error: "El cambio no es un JSON válido" }]);
  });
});

describe("comments", () => {
  it("adds, edits, replies, resolves and deletes", async () => {
    const [added, meta] = await reloop.json<Meta>("POST", `/api/comment/${vid}`, {
      json: {
        name: "Guido",
        text: "Más corto",
        t: 2.5,
        out: 4,
        draw: [{ tool: "rect", x1: 0, y1: 0, x2: 2, y2: 0.5 }],
      },
    });
    const comment = meta.comments.at(-1)!;
    expect([added, comment.text, comment.t, comment.out, comment.color]).toEqual([200, "Más corto", 2.5, 4, "#22C55E"]);

    const [edited, afterEdit] = await reloop.json<Meta>("PATCH", `/api/comment/${vid}`, {
      json: { cid: comment.id, text: "Más largo" },
    });
    expect([edited, afterEdit.comments.at(-1)!.text]).toEqual([200, "Más largo"]);

    const [replied, afterReply] = await reloop.json<Meta>("POST", `/api/reply/${vid}`, {
      json: { cid: comment.id, name: "Claude", text: "Listo" },
    });
    expect([replied, afterReply.comments.at(-1)!.replies]).toMatchObject([200, [{ name: "Claude", text: "Listo" }]]);

    const [resolved, afterResolve] = await reloop.json<Meta>("POST", `/api/resolve/${vid}`, {
      json: { cid: comment.id, resolved: true },
    });
    expect([resolved, afterResolve.comments.at(-1)!.resolved]).toEqual([200, true]);

    const [deleted, afterDelete] = await reloop.json<Meta>("DELETE", `/api/comment/${vid}?cid=${comment.id}`);
    expect([deleted, afterDelete.comments.some((each) => each.id === comment.id)]).toEqual([200, false]);
  });

  it("refuses a comment without text or name, and a reply to a comment that is not there", async () => {
    expect(await reloop.json("POST", `/api/comment/${vid}`, { json: { text: "Sin nombre" } })).toEqual([
      400,
      { error: "faltan datos" },
    ]);
    expect(await reloop.json("POST", `/api/reply/${vid}`, { json: { cid: "nada", name: "A", text: "B" } })).toEqual([
      404,
      { error: "comentario no encontrado" },
    ]);
    expect(await reloop.json("POST", "/api/comment/0123456789", { json: { name: "A", text: "B" } })).toEqual([
      404,
      { error: "no existe" },
    ]);
  });

  it("counts a view", async () => {
    const [, before] = await reloop.json<Meta>("GET", `/api/meta/${vid}`);
    const [status, after] = await reloop.json<Meta>("POST", `/api/view/${vid}`);
    expect([status, after.views]).toEqual([200, before.views + 1]);
  });
});

const refusal = (field: string, length: number, max: number) => [
  400,
  { error: `${field} tiene ${length} caracteres y se admiten hasta ${max}: acortá el texto` },
];

const label = (length: number) => [{ tool: "text", x1: 0, y1: 0, x2: 1, y2: 1, text: "m".repeat(length) }];

describe("a text over its limit", () => {
  it("is refused with its name and nothing of the change is saved", async () => {
    const video = await addVideo(reloop);
    const saved = async () => (await reloop.json<Meta>("GET", `/api/meta/${video}`))[1];
    const [, withComment] = await reloop.json<Meta>("POST", `/api/comment/${video}`, {
      json: { name: "Guido", text: "Más corto", t: 1 },
    });
    const cid = withComment.comments[0]!.id;
    const before = await saved();
    const longName = "N".repeat(61);
    const cases: [string, string, object, unknown[]][] = [
      ["PATCH", "meta", { status: "review", title: "T".repeat(201) }, refusal("El título", 201, 200)],
      ["POST", "comment", { name: "Guido", text: "c".repeat(4001) }, refusal("El comentario", 4001, 4000)],
      ["POST", "comment", { name: longName, text: "Hola" }, refusal("El nombre", 61, 60)],
      [
        "POST",
        "comment",
        { name: "Guido", text: "Hola", draw: label(201) },
        refusal("El texto escrito sobre la imagen", 201, 200),
      ],
      ["PATCH", "comment", { cid, name: "Guido", text: "c".repeat(4001) }, refusal("El comentario", 4001, 4000)],
      ["POST", "reply", { cid, name: "Guido", text: "r".repeat(2001) }, refusal("La respuesta", 2001, 2000)],
      ["POST", "reply", { cid, name: longName, text: "Hola" }, refusal("El nombre", 61, 60)],
      ["POST", "resolve", { cid, name: longName, resolved: true }, refusal("El nombre", 61, 60)],
    ];
    for (const [method, route, json, expected] of cases)
      expect(await reloop.json(method, `/api/${route}/${video}`, { json })).toEqual(expected);
    expect(await saved(), "ERROR: un cambio rechazado dejó algo guardado").toEqual(before);
  });

  it("goes in whole when it just fits", async () => {
    const video = await addVideo(reloop);
    const [status, meta] = await reloop.json<Meta>("POST", `/api/comment/${video}`, {
      json: { name: "N".repeat(60), text: "c".repeat(4000), t: 1 },
    });
    expect([status, meta.comments[0]!.name.length, meta.comments[0]!.text.length]).toEqual([200, 60, 4000]);
  });
});

describe("feedback for Claude", () => {
  it("lists the comments by time with timecodes and the skill's name", async () => {
    const other = await addVideo(reloop, { skill: "reel", fps: 25 });
    await reloop.json("POST", `/api/comment/${other}`, { json: { name: "Guido", text: "segundo", t: 3 } });
    await reloop.json("POST", `/api/comment/${other}`, { json: { name: "Guido", text: "primero", t: 1.5 } });
    const [status, feedback] = await reloop.json<{
      video: Record<string, unknown>;
      comments: { text: string; when: unknown }[];
    }>("GET", `/api/feedback/${other}`);
    expect(status).toBe(200);
    expect(feedback.video).toMatchObject({
      id: other,
      skill: "reel",
      skill_name: "Reel (skill editar-reels)",
      fps: 25,
      url: `http://127.0.0.1:8795/v/${other}`,
    });
    expect(feedback.comments.map((comment) => [comment.text, comment.when])).toEqual([
      ["primero", { at: "00:00:01:12", at_s: 1.5 }],
      ["segundo", { at: "00:00:03:00", at_s: 3 }],
    ]);
  });

  it("is a 404 for a video that does not exist", async () => {
    expect(await reloop.json("GET", "/api/feedback/0123456789")).toEqual([404, { error: "no existe" }]);
  });
});

describe("Claude revisa primero", () => {
  it("stores the check and the owner's decision", async () => {
    const [stored, meta] = await reloop.json<{ claudeCheck: { items: { regla: string; ok: boolean }[] } }>(
      "PUT",
      `/api/check/${vid}`,
      {
        json: { items: [{ regla: "Gancho arriba", ok: true, tiempos: [1.234] }], cuadros: 3 },
      },
    );
    expect([stored, meta.claudeCheck.items]).toMatchObject([
      200,
      [{ regla: "Gancho arriba", ok: true, tiempos: [1.23] }],
    ]);
    const [decided, afterDecision] = await reloop.json<{ claudeCheck: { decision: string } }>(
      "POST",
      `/api/check/${vid}`,
      {
        json: { decision: "aceptado", tildados: [0] },
      },
    );
    expect([decided, afterDecision.claudeCheck.decision]).toEqual([200, "aceptado"]);
  });

  it("refuses a check without items, and a decision for a video without one", async () => {
    expect(await reloop.json("PUT", `/api/check/${vid}`, { json: { nada: 1 } })).toEqual([
      400,
      { error: "revisión inválida" },
    ]);
    const other = await addVideo(reloop);
    expect(await reloop.json("POST", `/api/check/${other}`, { json: { decision: "aceptado" } })).toEqual([
      404,
      { error: "este video no tiene feedback de Claude" },
    ]);
  });
});

describe("transcription and dictation on the computer", () => {
  it("say that Claude does them on the computer", async () => {
    expect(await reloop.json("POST", `/api/transcribe/${vid}`)).toEqual([
      501,
      { error: "Acá no hay transcripción automática: la hace Claude en tu compu" },
    ]);
    expect(await reloop.json("POST", "/api/dictate", { body: "x" })).toEqual([501, { error: "sin IA" }]);
  });

  it("keeps the transcription Claude made", async () => {
    const [status, meta] = await reloop.json<{ tx: { status: string; text: string } }>("PATCH", `/api/meta/${vid}`, {
      json: {
        tx: {
          segments: [
            { s: 0, e: 1, t: "hola" },
            { s: 1, e: 2, t: "che" },
          ],
        },
      },
    });
    expect([status, meta.tx.status, meta.tx.text]).toEqual([200, "done", "hola che"]);
  });
});

describe("skills", () => {
  it("lists the kit's and the owner's, and keeps what the computer sends", async () => {
    const [saved, body] = await reloop.json<{ skills: { v: string; custom: boolean }[] }>("PUT", "/api/skills", {
      json: { "mi-skill": "Mi skill", reel: "pisada" },
    });
    expect(saved).toBe(200);
    expect(body.skills.filter((skill) => skill.custom).map((skill) => skill.v)).toEqual(["mi-skill"]);
    expect(body.skills.at(-1)).toEqual({ v: "otro", n: "Otro", custom: false });
  });

  it("refuses the list from the phone and a list that is not an object", async () => {
    expect(await reloop.json("PUT", "/api/skills", { json: {}, headers: { "x-phone-door": "x" } })).toEqual([
      403,
      { error: "Tus skills se suman desde la compu, pidiéndoselo a Claude" },
    ]);
    expect(await reloop.json("PUT", "/api/skills", { json: [1] })).toEqual([400, { error: "lista" }]);
  });
});
