/**
 * The pauses of a video (owner only, 03/12/2026): `reloop.py upload --pauses` saves them, the page (computer and phone)
 * marks each one with the person's name, Claude marks with `reloop.py pauses mark`, and `reloop.py pauses sync` merges
 * the marks of Reloop and of the `<raw>.pause_marks.json` file and writes the result in both places. Since 03/12/2026
 * Claude atento (`tools/watcher.py`) runs that sync by itself: right after each mark (`notePauseMark`) and every minute.
 */
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrNull, sendJson } from "../http.ts";
import { PHONE_DOOR_HEADER, onlyOnTheComputer, requireOwner, videoIdParam } from "../middleware.ts";
import {
  CLAUDE_AUTHOR,
  PAUSE_DECISIONS,
  cleanMark,
  cleanUpload,
  editPauses,
  existingPauses,
  isClaude,
  mergeMarks,
  videosWithPauses,
  type PauseDecision,
  type PauseMark,
  type VideoPauses,
} from "../storage/pauses.ts";
import { editMeta, getMeta } from "../storage/video-meta.ts";
import { notePauseMark } from "../storage/watch-state.ts";

const VID = ":vid";

/** A mark from the page (author: the person of the video) or from `reloop.py pauses mark` (author: claude). */
export interface PauseMarkSent {
  id: string;
  decision: PauseDecision;
  /** Without it, the person of the video (the page). */
  author?: string;
  needsReview?: boolean;
  note?: string;
}

/** The marks of one `<raw>.pause_marks.json`, as `reloop.py pauses sync` read them. */
export interface PauseSyncSent {
  marksFile: string;
  marks: PauseMark[];
}

/** The person of the video's pauses as a mark author: their name in lowercase, without spaces at the ends. */
const personAuthor = (name: string) => name.trim().toLowerCase();

export const pausesRoutes = new Hono<ReloopEnv>()
  .use("/api/pauses", requireOwner, onlyOnTheComputer)
  .use("/api/pauses/*", requireOwner)
  .get("/api/pauses", async (c) => sendJson(c, { videos: await videosWithPauses(c.env) }))
  .get(`/api/pauses/${VID}`, async (c) => sendJson<VideoPauses>(c, await existingPauses(c.env, videoIdParam(c))))
  // what `reloop.py upload --pauses` sends: the pauses replace the old ones, the marks are merged (none is lost)
  .put(`/api/pauses/${VID}`, onlyOnTheComputer, jsonBody<Omit<VideoPauses, "updatedAt">>(), async (c) => {
    if (c.req.header(PHONE_DOOR_HEADER)) fail(403, "Las pausas se suben desde la compu, con reloop.py upload --pauses");
    const vid = videoIdParam(c);
    if (!(await getMeta(c.env, vid))) fail(404, "Ese video no existe");
    const sent = cleanUpload(c.req.valid("json").value, personAuthor(c.get("ownerName")));
    const saved = await editPauses(
      c.env,
      vid,
      (pauses) => {
        const marksBefore = new Map(pauses.sources.map((source) => [source.marksFile, source.marks]));
        pauses.person = sent.person;
        pauses.sources = sent.sources.map((source) => ({
          ...source,
          marks: mergeMarks(marksBefore.get(source.marksFile) ?? [], source.marks),
        }));
      },
      () => ({ person: sent.person, sources: [], updatedAt: "" }),
    );
    // the page asks for the pauses only when the meta says there are (no 404 for every other video)
    await editMeta(c.env, vid, (meta) => {
      if (meta.hasPauses) return false;
      meta.hasPauses = true;
    });
    return sendJson(c, saved);
  })
  .post(`/api/pauses/${VID}/mark`, jsonBody<PauseMarkSent>(), async (c) => {
    const vid = videoIdParam(c);
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent || typeof sent.id !== "string") fail(400, "Falta la pausa: mandá {id, decision}");
    if (!PAUSE_DECISIONS.includes(sent.decision as PauseDecision))
      fail(400, `La decisión «${String(sent.decision).slice(0, 20)}» no existe: usá ${PAUSE_DECISIONS.join(", ")}`);
    const saved = await editPauses(c.env, vid, (pauses) => {
      const source = pauses.sources.find((each) => each.pauses.some((pause) => pause.id === sent.id));
      if (!source) fail(404, `Este video no tiene la pausa «${String(sent.id).slice(0, 40)}»`);
      const author = typeof sent.author === "string" && sent.author.trim() ? sent.author.trim() : pauses.person;
      const mark = cleanMark({
        id: sent.id,
        decision: sent.decision,
        author: isClaude(author) ? CLAUDE_AUTHOR : author,
        at: new Date().toISOString(),
        needs_review: sent.needsReview === true,
        note: sent.note,
      });
      if (!mark) fail(400, "La marca no es válida: mandá {id, decision}");
      const claude = isClaude(mark.author);
      if (claude && source.marks.some((each) => each.id === mark.id && !isClaude(each.author)))
        fail(409, `La pausa ${mark.id} ya tiene una marca de la persona: Claude no la pisa`);
      source.marks = [...source.marks.filter((each) => each.id !== mark.id || isClaude(each.author) !== claude), mark];
    });
    // 03/12/2026 · Claude atento writes it in the marks file by itself (the `pauses:<ms>` token of the listener)
    await notePauseMark(c.env, vid);
    return sendJson(c, saved);
  })
  // the marks of a file: merged with Reloop's; the answer is what `reloop.py` writes back to the file
  .post(`/api/pauses/${VID}/sync`, onlyOnTheComputer, jsonBody<PauseSyncSent>(), async (c) => {
    const vid = videoIdParam(c);
    const sent = objectOrNull(c.req.valid("json"));
    if (!sent || typeof sent.marksFile !== "string" || !Array.isArray(sent.marks))
      fail(400, "Mandá {marksFile, marks}: el archivo de marcas y sus marcas");
    const fromFile = sent.marks.map(cleanMark).filter((mark): mark is PauseMark => !!mark);
    let merged: PauseMark[] = [];
    await editPauses(c.env, vid, (pauses) => {
      const source = pauses.sources.find((each) => each.marksFile === sent.marksFile);
      if (!source)
        fail(404, `Este video no tiene pausas con el archivo de marcas «${String(sent.marksFile).slice(0, 300)}»`);
      merged = mergeMarks(source.marks, fromFile);
      // nothing new from the file: no write (Claude atento syncs every video every minute)
      if (JSON.stringify(merged) === JSON.stringify(source.marks)) return false;
      source.marks = merged;
    });
    return sendJson(c, { marks: merged });
  });
