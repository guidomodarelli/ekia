/**
 * The scenes of a video (owner only): `reloop.py upload --scenes` brings them with the draft, the page changes how a
 * phrase is shown and `reloop.py scenes` takes that back to the draft and draws the pictures that are missing.
 *
 * Every change of the page is a version of its own, so undoing it is going back to the one before (`routes/history.ts`).
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { decode } from "jpeg-js";
import { wordsLost } from "../../comun/protections.ts";
import type { BoardView, Direction, SceneBoard, SceneTimes, ShownVideo } from "../../comun/scenes.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, queryOf, sendJson } from "../http.ts";
import { PHONE_DOOR_HEADER, onlyOnTheComputer, requireOwner, videoIdParam } from "../middleware.ts";
import { readProtections, refuseLocked } from "../storage/protections.ts";
import { confirmRevision, contentOf, sameContent, signatureOf } from "../storage/revisions.ts";
import {
  boardView,
  changeScenes,
  cleanDirection,
  cleanShown,
  cleanTimes,
  filmOf,
  impactOf,
  MISSING_SCENES,
  previewKey,
  readScenes,
  refuseOutdated,
  withPreview,
  withSceneEdit,
  withValueEdit,
  type SceneEdit,
  type ValueEdit,
} from "../storage/scenes.ts";
import { editMeta, getMeta } from "../storage/video-meta.ts";

const VID = ":vid";
const KEY = ":key{[a-f0-9]{32}}";
const MAX_PREVIEW_BYTES = 4 * 1048576;
// El kit reduce a la mitad cada dimensión. Una toma 4K produce una vista de unos dos megapíxeles.
const PREVIEW_LIMITS = {
  useTArray: true,
  formatAsRGBA: false,
  tolerantDecoding: false,
  maxResolutionInMP: 4,
  maxMemoryUsageInMB: 64,
} as const;

/** Una subida interrumpida debe mantener pendiente la vista y conservar el archivo anterior. */
function readablePreview(bytes: Uint8Array): boolean {
  if (bytes.length > MAX_PREVIEW_BYTES || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false;
  try {
    const { width, height } = decode(bytes, PREVIEW_LIMITS);
    return width > 0 && height > 0;
  } catch {
    return false;
  }
}

const FROM_THE_COMPUTER = "Las escenas se suben desde la compu, con reloop.py.";
const OTHER_DIRECTION =
  "Las escenas del borrador no son las de Reloop. Traé las de Reloop con «reloop.py scenes pull» o proponé las tuyas con «reloop.py scenes propose».";
const LOCKED = "Este dato está protegido. Desbloquealo para cambiarlo:";

/** What the kit sends: the direction of a draft with the times of its voice. */
export interface ScenesSent extends Direction {
  shown: ShownVideo;
  draftFile: string;
  times: SceneTimes[];
}

function fromTheComputer(c: Context<ReloopEnv>): string {
  if (c.req.header(PHONE_DOOR_HEADER)) fail(403, FROM_THE_COMPUTER);
  return videoIdParam(c);
}

export const scenesRoutes = new Hono<ReloopEnv>()
  .use("/api/scenes/*", onlyOnTheComputer, requireOwner)
  .get(`/api/scenes/${VID}`, async (c) => {
    const board = (await readScenes(c.env, videoIdParam(c))) ?? fail(404, MISSING_SCENES);
    return sendJson<BoardView>(c, await boardView(board));
  })
  .put(`/api/scenes/${VID}`, jsonBody<ScenesSent>(), async (c) => {
    const vid = fromTheComputer(c);
    if (!(await getMeta(c.env, vid))) fail(404, "Ese video no existe");
    const sent = objectOrEmpty(c.req.valid("json"));
    const direction = cleanDirection(sent);
    const times = cleanTimes(sent.times, direction);
    const draftFile = String(sent.draftFile ?? "").slice(0, 1000);
    const saved = await changeScenes(
      c.env,
      vid,
      async (board) => {
        if (board) {
          if (!sameContent(contentOf("scenes", board), { ...direction })) fail(409, OTHER_DIRECTION);
          return { ...board, times, draftFile };
        }
        const createdAt = new Date().toISOString();
        const created: SceneBoard = {
          id: vid,
          ...direction,
          shown: cleanShown(sent.shown),
          draftFile,
          times,
          previews: [],
          film: {},
          createdAt,
          updatedAt: createdAt,
        };
        return { ...created, film: await filmOf(created) };
      },
      signatureOf(c.req),
    );
    await confirmRevision(c.env, "scenes", saved, saved.updatedAt);
    // the page asks for the scenes only when the meta says there are
    await editMeta(c.env, vid, (meta) => {
      if (meta.hasScenes) return false;
      meta.hasScenes = true;
    });
    return sendJson<BoardView>(c, await boardView(saved));
  })
  .post(`/api/scenes/${VID}/impact`, jsonBody<SceneEdit>(), async (c) => {
    const board = (await readScenes(c.env, videoIdParam(c))) ?? fail(404, MISSING_SCENES);
    const sent = objectOrEmpty(c.req.valid("json"));
    refuseOutdated(board, sent.version);
    return sendJson(c, await impactOf(board, withSceneEdit(board, sent)));
  })
  .patch(`/api/scenes/${VID}`, jsonBody<SceneEdit | ValueEdit>(), async (c) => {
    const vid = videoIdParam(c);
    const sent = objectOrEmpty(c.req.valid("json"));
    const protections = await readProtections(c.env, "scenes", vid);
    const saved = await changeScenes(
      c.env,
      vid,
      (board) => {
        if (!board) return fail(404, MISSING_SCENES);
        refuseOutdated(board, sent.version);
        const next = sent.field === undefined ? withSceneEdit(board, sent) : withValueEdit(board, sent);
        const lost = wordsLost("scenes", protections, contentOf("scenes", board), contentOf("scenes", next));
        refuseLocked(lost, [], LOCKED);
        return next;
      },
      signatureOf(c.req),
    );
    await confirmRevision(c.env, "scenes", saved, saved.updatedAt);
    return sendJson<BoardView>(c, await boardView(saved));
  })
  .put(`/api/scenes/${VID}/previews/${KEY}`, queryOf<{ link: string }>(), async (c) => {
    const vid = fromTheComputer(c);
    const { key } = c.req.param();
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (!readablePreview(bytes))
      fail(400, "Volvé a subir la vista previa como JPEG completo de hasta 4 MB y 4 megapíxeles.");
    const checked = async (board: SceneBoard | null) =>
      await withPreview(board ?? fail(404, MISSING_SCENES), c.req.query("link") ?? "", key);
    // the picture is there before the scene names it
    await checked(await readScenes(c.env, vid));
    await c.env.VIDEOS.put(previewKey(vid, key), bytes, { httpMetadata: { contentType: "image/jpeg" } });
    return sendJson<BoardView>(c, await boardView(await changeScenes(c.env, vid, checked, signatureOf(c.req))));
  })
  .get(`/api/scenes/${VID}/previews/${KEY}`, async (c) => {
    const stored = await c.env.VIDEOS.get(previewKey(videoIdParam(c), c.req.param("key")));
    if (!stored) return fail(404, "Esa vista previa no está.");
    // its name says what it was drawn from, so it never changes
    return c.body(stored.body as never, 200, {
      "content-type": "image/jpeg",
      "content-length": String(stored.size),
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    });
  });
