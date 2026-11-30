/**
 * The library (owner only): the videos, the trash, the folders, the actions on several videos, the storage used,
 * the recorder's log, and the statuses robots ask for.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, queryOf, sendJson } from "../http.ts";
import { requireOwner, unknownRouteMessage } from "../middleware.ts";
import { folderName, getFolders, isFolderId, putFolders, sameName, type Folder } from "../storage/folders.ts";
import {
  TRASH_DAYS,
  deleteForever,
  eachMeta,
  editMeta,
  getMeta,
  isVideoId,
  librarySummary,
  listObjects,
  moveToTrash,
  newId,
  purgeOldTrash,
  videoRow,
  type LibraryRow,
  type VideoStatus,
} from "../storage/video-meta.ts";
import { STATUS_CHANGES, notifyWatch, refuseWhileClaudeHas, type WatchNotice } from "../storage/watch-state.ts";

/** The review statuses a video can have. */
export const STATUSES: VideoStatus[] = ["review", "redo", "rejected", "approved"];
const BULK_ACTIONS = ["move", "pin", "unpin", "status"] as const;
/** At most this many «Claude atento» notices per bulk action. */
const MAX_BULK_NOTICES = 25;

/** newest first. No localeCompare: its collator costs ~9 ms of CPU the first time (09/11/2026). ISO dates sort fine as text. */
const newestFirst = (first: { created: unknown }, second: { created: unknown }) => {
  const a = String(first.created);
  const b = String(second.created);
  return a < b ? 1 : a > b ? -1 : 0;
};

/** The `:folder` of the path when it is a folder id; else the request is an unknown route (404), as it always was. */
function folderIdParam(c: Context<ReloopEnv>): string {
  const id = c.req.param("folder");
  if (!isFolderId(id)) fail(404, unknownRouteMessage(c.req.method, new URL(c.req.url).pathname));
  return id;
}

/** One library row with its file's size. */
export type LibraryVideoRow = LibraryRow & { size: number };

/** What `POST /api/videos/bulk` gets: the videos, the action and its value (the folder or the status). */
export interface BulkSent {
  vids: string[];
  action: "move" | "pin" | "unpin" | "status" | "delete" | "restore" | "purge";
  value?: string | null;
}

export const libraryRoutes = new Hono<ReloopEnv>()
  // for robots: the status of several videos in a single request (you need to know the ids: it does not list the library)
  .get("/api/statuses", queryOf<{ vids: string }>(), async (c) => {
    const vids = (c.req.query("vids") || "").split(",").filter(isVideoId).slice(0, 500);
    const summary = await librarySummary(c.env, c.get("ownerName"));
    const statuses: Record<string, { status: VideoStatus | null; comments: number }> = {};
    for (const vid of vids) {
      const entry = summary[vid];
      if (entry) statuses[vid] = { status: entry.row.status, comments: entry.row.comments };
    }
    return sendJson(c, statuses);
  })
  .get("/api/videos", requireOwner, async (c) => {
    const ownerName = c.get("ownerName");
    const [objects, summary] = await Promise.all([
      listObjects(c.env.VIDEOS, "v/"),
      // if it fails, they are read one by one as before
      librarySummary(c.env, ownerName).catch((summaryError: unknown) => {
        console.error("library: no pude armar el resumen de la biblioteca; leo cada video", summaryError);
        return {};
      }),
    ]);
    const rows = await Promise.all(
      objects.map(async (object): Promise<LibraryVideoRow | null> => {
        if (object.customMetadata?.hidden === "1") return null; // hidden uploads (slides and plates): never in the library
        const vid = object.key.slice(2);
        const entry = (summary as Record<string, { row: LibraryRow }>)[vid];
        if (entry) return { ...entry.row, size: object.size };
        if (/^image\//i.test(object.httpMetadata?.contentType || "")) return null; // loose images: not library videos
        const meta = await getMeta(c.env, vid);
        return meta && { ...videoRow(meta, ownerName), size: object.size };
      }),
    );
    return sendJson(c, rows.filter((row): row is LibraryVideoRow => !!row && !row.trashedAt).sort(newestFirst));
  })
  // 28/11/2026: the deleted videos, to restore them (those older than 30 days are deleted for good)
  .get("/api/trash", requireOwner, async (c) => {
    const ownerName = c.get("ownerName");
    const purged = await purgeOldTrash(c.env, ownerName);
    const summary = await librarySummary(c.env, ownerName);
    const videos = Object.values(summary)
      .map((entry) => entry.row)
      .filter((row): row is LibraryRow & { trashedAt: string } => !!row.trashedAt)
      .sort((first, second) => (first.trashedAt < second.trashedAt ? 1 : -1));
    return sendJson(c, { days: TRASH_DAYS, purged, videos });
  })
  .get("/api/folders", requireOwner, async (c) => sendJson(c, await getFolders(c.env)))
  .post("/api/folders", requireOwner, jsonBody<{ name: string; parent?: string | null }>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const name = folderName(sent.name);
    if (!name) fail(400, "Poné un nombre para la carpeta");
    const folders = await getFolders(c.env);
    const parent = folders.some((folder) => folder.id === sent.parent) ? String(sent.parent) : null;
    const duplicate = sameName(folders, name, parent);
    if (duplicate) fail(409, `Ya tenés una carpeta "${duplicate.name}" acá`);
    const folder: Folder = {
      id: newId().slice(0, 8),
      name,
      ...(parent ? { parent } : {}),
      created: new Date().toISOString(),
    };
    folders.push(folder);
    await putFolders(c.env, folders);
    return sendJson(c, folder);
  })
  .patch("/api/folders/:folder", requireOwner, jsonBody<{ name: string }>(), async (c) => {
    const folders = await getFolders(c.env);
    const folder = folders.find((each) => each.id === folderIdParam(c));
    if (!folder) fail(404, "Esa carpeta no existe");
    const name = folderName(objectOrEmpty(c.req.valid("json")).name);
    if (!name) fail(400, "Poné un nombre para la carpeta");
    const duplicate = sameName(folders, name, folder.parent, folder);
    if (duplicate) fail(409, `Ya tenés una carpeta "${duplicate.name}" acá`);
    folder.name = name;
    await putFolders(c.env, folders);
    return sendJson(c, folder);
  })
  // videos and subfolders are not deleted: they move up to the parent folder (or to the library)
  .delete("/api/folders/:folder", requireOwner, async (c) => {
    const folders = await getFolders(c.env);
    const folder = folders.find((each) => each.id === folderIdParam(c));
    if (!folder) fail(404, "Esa carpeta no existe");
    const up = folder.parent || null;
    await putFolders(
      c.env,
      folders
        .filter((each) => each !== folder)
        .map((each) => {
          if (each.parent !== folder.id) return each;
          const { parent: _deletedParent, ...moved } = each;
          return up ? { ...moved, parent: up } : moved;
        }),
    );
    await eachMeta(c.env, async (meta) => {
      if (meta.folder !== folder.id) return;
      await editMeta(c.env, meta.vid, (current) => {
        if (current.folder !== folder.id) return false;
        current.folder = up;
      });
    });
    return sendJson(c, { ok: true as const });
  })
  // actions on several videos: move, pin, status, delete (to the trash), restore, purge (for good, only from the trash)
  .post("/api/videos/bulk", requireOwner, jsonBody<BulkSent>(), async (c) => {
    const sent = objectOrEmpty(c.req.valid("json"));
    const vids = [...new Set((Array.isArray(sent.vids) ? sent.vids : []).filter(isVideoId))].slice(0, 300);
    const action = sent.action;
    if (!vids.length) fail(400, "No elegiste videos");
    if (action === "delete" || action === "restore") {
      const moved = await Promise.all(vids.map((vid) => moveToTrash(c.env, vid, action === "restore")));
      return sendJson(c, {
        ok: true as const,
        n: moved.filter(Boolean).length,
        trashed: action === "delete",
        days: TRASH_DAYS,
      });
    }
    if (action === "purge") {
      const trashed = (
        await Promise.all(vids.map(async (vid) => ((await getMeta(c.env, vid))?.trashedAt ? vid : null)))
      ).filter((vid): vid is string => !!vid);
      await Promise.all(trashed.map((vid) => deleteForever(c.env, vid)));
      return sendJson(c, { ok: true as const, n: trashed.length });
    }
    const bulkAction = BULK_ACTIONS.find((each) => each === action);
    if (!bulkAction)
      fail(
        400,
        `Acción desconocida «${String(action).slice(0, 30)}»: puede ser move, pin, unpin, status, delete, restore o purge`,
      );
    const folder = bulkAction === "move" ? (sent.value as string | null) || null : undefined;
    if (folder && !(await getFolders(c.env)).some((each) => each.id === folder)) fail(400, "Esa carpeta no existe");
    if (bulkAction === "status" && sent.value && !STATUSES.includes(sent.value as VideoStatus)) fail(400, "estado");
    if (bulkAction === "status") await refuseWhileClaudeHas(c.env, vids); // 29-11
    const now = new Date().toISOString();
    const notices: WatchNotice[] = [];
    await Promise.all(
      vids.map(async (vid) => {
        let previousStatus: VideoStatus | null | undefined;
        const meta = await editMeta(c.env, vid, (current) => {
          previousStatus = current.status;
          if (bulkAction === "move") current.folder = folder ?? null;
          else if (bulkAction === "pin") current.pinnedAt = current.pinnedAt || now;
          else if (bulkAction === "unpin") current.pinnedAt = null;
          else current.status = (sent.value as VideoStatus | null) || null;
        });
        if (!meta) return;
        const kind = STATUS_CHANGES[meta.status || ""];
        if (bulkAction === "status" && kind && meta.status !== previousStatus && notices.length < MAX_BULK_NOTICES) {
          notices.push({ kind, vid: meta.vid, title: meta.title, skill: meta.skill || null });
        }
      }),
    );
    // 21-11: «Claude atento» · 29-11: saved before answering (videos[vid] «requested»)
    if (notices.length) await notifyWatch(c.env, c.executionCtx as never, notices);
    return sendJson(c, { ok: true as const, n: vids.length });
  })
  // 28/11/2026: goes to the trash (restored with bulk «restore»)
  .delete("/api/videos/:vid", requireOwner, async (c) => {
    const vid = c.req.param("vid");
    if (!isVideoId(vid)) fail(400, "id");
    const meta = await moveToTrash(c.env, vid);
    if (!meta) fail(404, "no existe");
    return sendJson(c, { ok: true as const, trashed: true as const, days: TRASH_DAYS });
  })
  .post("/api/log", async (c) => {
    const text = await c.req.text();
    await c.env.VIDEOS.put(`log/${Date.now()}`, text.slice(0, 4000));
    return sendJson(c, { ok: true as const });
  })
  // bytes = the whole bucket (what counts for the free 10 GB, hidden uploads too); hiddenBytes = how much of that are slides and plates
  .get("/api/storage", requireOwner, async (c) => {
    let bytes = 0;
    let hiddenBytes = 0;
    let cursor: string | undefined;
    do {
      const page = await c.env.VIDEOS.list({ ...(cursor ? { cursor } : {}), limit: 1000, include: ["customMetadata"] });
      for (const object of page.objects) {
        bytes += object.size;
        if (object.customMetadata?.hidden === "1") hiddenBytes += object.size;
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return sendJson(c, { bytes, hiddenBytes, limit: 10 * 1024 ** 3 });
  });
