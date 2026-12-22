// @vitest-environment node
/**
 * The pauses of a video (`/api/pauses`, 03/12/2026): the pauses `cut.py` measured between words (`<cut>.pauses.json`,
 * schema `slate.cut_pauses/1`) and the marks of the person and of Claude (`<raw>.pause_marks.json`, schema
 * `slate.pause_marks/1`). `reloop.py upload --pauses` saves them in `pauses/<vid>.json` with the paths of their files on
 * the computer; the page marks each pause; `reloop.py pauses sync` brings the marks of the file and leaves the merge in
 * both places. At most one mark per author kind (the person, Claude) per pause: the newest one wins.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

type Mark = { id: string; decision: string; author: string; at: string; needs_review: boolean; note?: string };
type Source = {
  raw: string;
  marksFile: string;
  marksSource: string;
  pausesFiles: string[];
  pauses: unknown[];
  marks: Mark[];
};
type VideoPauses = { person: string; sources: Source[]; updatedAt: string };

const pause = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  segment: 1,
  before: { index: 6, word: "que" },
  after: { index: 7, word: "escriba" },
  start: 4.17,
  end: 4.5,
  duration: 0.33,
  kind: "unintentional",
  reasons: ["la voz sigue en el mismo tono"],
  signals: { punctuation: null, motion_ratio: 1.016 },
  confidence: "high",
  confidence_reasons: [],
  decided_by: "classifier",
  result_duration: 0.13,
  shortened: true,
  mark: null,
  reelAt: 2.4,
  reelNote: null,
  ...extra,
});

const MARKS_FILE = "C:/Editar con IA/3 Edited/skill/IMG_5064.pause_marks.json";

const upload = (marks: Mark[] = []) => ({
  person: "guido",
  sources: [
    {
      raw: "IMG_5064.MOV",
      marksFile: MARKS_FILE,
      marksSource: "../../2 Raw/skill/IMG_5064.MOV",
      pausesFiles: ["C:/Editar con IA/3 Edited/skill/IMG_5064_cut.pauses.json"],
      pauses: [pause("p8e9e40e389"), pause("p1454050aa1", { confidence: "low", kind: "action" })],
      marks,
    },
  ],
});

describe("pauses", () => {
  it("answers 404 with what to do for a video without pauses", async () => {
    const vid = await addVideo(reloop);
    const [status, body] = await reloop.json<{ error: string }>("GET", `/api/pauses/${vid}`);
    expect(status).toBe(404);
    expect(body.error).toContain("--pauses");
  });

  it("saves the pauses of an upload and gives them back with their files", async () => {
    const vid = await addVideo(reloop);
    const [status, saved] = await reloop.json<VideoPauses>("PUT", `/api/pauses/${vid}`, { json: upload() });
    expect(status).toBe(200);
    expect(saved.person).toBe("guido");
    expect(saved.sources[0]?.marksFile).toBe(MARKS_FILE);
    expect(saved.sources[0]?.pauses).toHaveLength(2);
    const [, read] = await reloop.json<VideoPauses>("GET", `/api/pauses/${vid}`);
    expect(read).toEqual(saved);
    const [, listed] = await reloop.json<{ videos: string[] }>("GET", "/api/pauses");
    expect(listed.videos).toContain(vid);
    const [, meta] = await reloop.json<{ hasPauses?: boolean }>("GET", `/api/meta/${vid}`);
    expect(meta.hasPauses).toBe(true);
  });

  it("refuses pauses for a video that does not exist and a broken upload, saying why", async () => {
    const [missing] = await reloop.json("PUT", "/api/pauses/abcdef0123", { json: upload() });
    expect(missing).toBe(404);
    const vid = await addVideo(reloop);
    const [broken, body] = await reloop.json<{ error: string }>("PUT", `/api/pauses/${vid}`, {
      json: { person: "guido", sources: [{ raw: "x", pauses: "no" }] },
    });
    expect(broken).toBe(400);
    expect(body.error).toMatch(/pausas/i);
  });

  it("marks a pause from the page with the person's name, replacing their previous mark", async () => {
    const vid = await addVideo(reloop);
    await reloop.json("PUT", `/api/pauses/${vid}`, { json: upload() });
    await reloop.json("POST", `/api/pauses/${vid}/mark`, { json: { id: "p8e9e40e389", decision: "keep" } });
    const [status, after] = await reloop.json<VideoPauses>("POST", `/api/pauses/${vid}/mark`, {
      json: { id: "p8e9e40e389", decision: "shorten" },
    });
    expect(status).toBe(200);
    const marks = after.sources[0]!.marks;
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ id: "p8e9e40e389", decision: "shorten", author: "guido", needs_review: false });
    expect(marks[0]!.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/);
  });

  it("keeps Claude's mark beside the person's, and never lets Claude overwrite the person's", async () => {
    const vid = await addVideo(reloop);
    await reloop.json("PUT", `/api/pauses/${vid}`, { json: upload() });
    const [claudeStatus, withClaude] = await reloop.json<VideoPauses>("POST", `/api/pauses/${vid}/mark`, {
      json: { id: "p1454050aa1", decision: "keep", author: "claude", needsReview: true, note: "¿ceba el mate?" },
    });
    expect(claudeStatus).toBe(200);
    expect(withClaude.sources[0]!.marks[0]).toMatchObject({
      author: "claude",
      needs_review: true,
      note: "¿ceba el mate?",
    });
    await reloop.json("POST", `/api/pauses/${vid}/mark`, { json: { id: "p1454050aa1", decision: "ok" } });
    const [refused, body] = await reloop.json<{ error: string }>("POST", `/api/pauses/${vid}/mark`, {
      json: { id: "p1454050aa1", decision: "shorten", author: "claude" },
    });
    expect(refused).toBe(409);
    expect(body.error).toContain("persona");
    const [, read] = await reloop.json<VideoPauses>("GET", `/api/pauses/${vid}`);
    expect(read.sources[0]!.marks.map((mark) => [mark.author, mark.decision])).toEqual([
      ["claude", "keep"],
      ["guido", "ok"],
    ]);
  });

  it("refuses a mark of a pause that is not there or a decision that does not exist", async () => {
    const vid = await addVideo(reloop);
    await reloop.json("PUT", `/api/pauses/${vid}`, { json: upload() });
    const [unknownPause] = await reloop.json("POST", `/api/pauses/${vid}/mark`, {
      json: { id: "pffffffffff", decision: "keep" },
    });
    expect(unknownPause).toBe(404);
    const [unknownDecision, body] = await reloop.json<{ error: string }>("POST", `/api/pauses/${vid}/mark`, {
      json: { id: "p8e9e40e389", decision: "borrar" },
    });
    expect(unknownDecision).toBe(400);
    expect(body.error).toContain("keep");
  });

  it("refuses a note or an author over its limit, from the page, a file or an upload, and keeps what it had", async () => {
    const vid = await addVideo(reloop);
    const [, saved] = await reloop.json<VideoPauses>("PUT", `/api/pauses/${vid}`, { json: upload() });
    const id = "p8e9e40e389";
    const long: Mark = { id, decision: "keep", author: "guido", at: "2026-12-01T10:00:00.000Z", needs_review: false };
    const noteRefusal = [
      400,
      { error: `La nota de la pausa ${id} tiene 1001 caracteres y se admiten hasta 1000: acortá el texto` },
    ];
    const note = "n".repeat(1001);
    const mark = (json: object) =>
      reloop.json("POST", `/api/pauses/${vid}/mark`, { json: { id, decision: "keep", ...json } });
    expect(await mark({ note })).toEqual(noteRefusal);
    expect(await mark({ author: "a".repeat(61) })).toEqual([
      400,
      { error: `El nombre de quien marca la pausa ${id} tiene 61 caracteres y se admiten hasta 60: acortá el texto` },
    ]);
    expect(
      await reloop.json("POST", `/api/pauses/${vid}/sync`, {
        json: { marksFile: MARKS_FILE, marks: [{ ...long, note }] },
      }),
    ).toEqual(noteRefusal);
    expect(await reloop.json("PUT", `/api/pauses/${vid}`, { json: upload([{ ...long, note }]) })).toEqual(noteRefusal);
    expect(await reloop.json("PUT", `/api/pauses/${vid}`, { json: { ...upload(), person: "p".repeat(61) } })).toEqual([
      400,
      { error: "El nombre de la persona tiene 61 caracteres y se admiten hasta 60: acortá el texto" },
    ]);
    expect(await reloop.json("GET", `/api/pauses/${vid}`)).toEqual([200, saved]);
  });

  it("merges the marks of the file on sync: the newest of each author kind wins, in both places", async () => {
    const vid = await addVideo(reloop);
    await reloop.json("PUT", `/api/pauses/${vid}`, {
      json: upload([
        { id: "p8e9e40e389", decision: "keep", author: "guido", at: "2026-12-03T10:00:00Z", needs_review: false },
      ]),
    });
    const fromFile: Mark[] = [
      // older than Reloop's: Reloop's stays
      { id: "p8e9e40e389", decision: "ok", author: "guido", at: "2026-12-03T09:00:00-03:00", needs_review: false },
      // only in the file: it comes in
      { id: "p1454050aa1", decision: "shorten", author: "claude", at: "2026-12-03T11:00:00+00:00", needs_review: true },
    ];
    const [status, merged] = await reloop.json<{ marks: Mark[] }>("POST", `/api/pauses/${vid}/sync`, {
      json: { marksFile: MARKS_FILE, marks: fromFile },
    });
    expect(status).toBe(200);
    // 09:00 in Buenos Aires is 12:00 UTC: newer than Reloop's 10:00 UTC
    expect(merged.marks.map((mark) => [mark.id, mark.author, mark.decision])).toEqual([
      ["p8e9e40e389", "guido", "ok"],
      ["p1454050aa1", "claude", "shorten"],
    ]);
    const [, read] = await reloop.json<VideoPauses>("GET", `/api/pauses/${vid}`);
    expect(read.sources[0]!.marks).toEqual(merged.marks);
    const [unknownFile] = await reloop.json("POST", `/api/pauses/${vid}/sync`, {
      json: { marksFile: "C:/otro.pause_marks.json", marks: [] },
    });
    expect(unknownFile).toBe(404);
  });

  it("keeps the marks of the page when the same video gets its pauses again", async () => {
    const vid = await addVideo(reloop);
    await reloop.json("PUT", `/api/pauses/${vid}`, { json: upload() });
    await reloop.json("POST", `/api/pauses/${vid}/mark`, { json: { id: "p8e9e40e389", decision: "keep" } });
    const [, again] = await reloop.json<VideoPauses>("PUT", `/api/pauses/${vid}`, { json: upload() });
    expect(again.sources[0]!.marks).toHaveLength(1);
  });

  it("deleting a video for good deletes its pauses", async () => {
    const vid = await addVideo(reloop);
    await reloop.json("PUT", `/api/pauses/${vid}`, { json: upload() });
    await reloop.json("POST", "/api/videos/bulk", { json: { vids: [vid], action: "delete" } });
    expect(await reloop.bucket.get(`pauses/${vid}.json`)).toBeTruthy(); // in the trash it keeps them
    await reloop.json("POST", "/api/videos/bulk", { json: { vids: [vid], action: "purge" } });
    expect(await reloop.bucket.get(`pauses/${vid}.json`)).toBeNull();
  });
});
