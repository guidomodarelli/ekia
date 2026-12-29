/**
 * Guiones (kit): the scripts your Claude writes (`preproduction.py`), the styles it copies from a video, the speaking
 * pace, and what you change on the page. Everything under `preproduction/` in the bucket.
 *
 * Any error inside these routes answers 400 with its message (a script without hooks, a body that is not JSON); a route
 * that is not one of these answers 404 «No encontrado».
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { Bindings, ReloopEnv } from "../env.ts";
import {
  ApiFailure,
  fail,
  isPlainObject,
  jsonBody,
  objectOrEmpty,
  parsedOrThrow,
  queryOf,
  sendJson,
  sendJsonStatus,
} from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { signatureOf, confirmRevision, deleteHistory, revisionOfDraft } from "../storage/revisions.ts";
import { missingScriptIdea, readIdeas, startIdeaForScript } from "../storage/ideas.ts";
import { episodeExists } from "../storage/series.ts";
import {
  PRE_SCRIPTS,
  PRE_STYLES,
  PRE_TRASH,
  checkAssistantSave,
  cleanPace,
  editScript,
  isScriptId,
  newScript,
  newStyle,
  scriptSummary,
  styleSummary,
  type PaceRecord,
  type Script,
  type ScriptEdit,
  type ScriptSummary,
  type Style,
} from "../storage/preproduction.ts";
import { deleteScriptChat } from "../storage/document-chat.ts";
import { changeScript, savedAt } from "../storage/script-documents.ts";
import {
  contentDispositionOf,
  deleteScriptFiles,
  settleScriptFiles,
  fileKey,
  isFileId,
  refuseHeavyFile,
  storeScriptFile,
} from "../storage/script-files.ts";
import { cutsOf } from "../storage/forecasts.ts";
import {
  checkedVerdict,
  deleteVerdicts,
  readText,
  readAtOf,
  saveVerdict,
  scriptOfDraft,
  verdictsOf,
  versionsOf,
} from "../storage/script-verdicts.ts";
import type { KeptVerdict, VerdictRequest } from "../../comun/script-verdicts.ts";
import type { SignalsRequest } from "../../comun/script-signals.ts";
import { DEFAULT_PACE, PACE_KEY } from "../storage/speaking-pace.ts";
import { checkedSignals, deleteSignals, saveSignals } from "../storage/script-signals.ts";

/** Deleted scripts wait this long in the trash. */
const TRASH_SECONDS = 7 * 86400;
const MISSING_SCRIPT = "Ese guion no existe (¿lo borraste?)";

const readDocument = async <T>(env: Bindings, key: string): Promise<T | null> => {
  const stored = await env.VIDEOS.get(key);
  return stored ? await stored.json<T>() : null;
};
const writeDocument = (env: Bindings, key: string, data: unknown) =>
  env.VIDEOS.put(key, JSON.stringify(data), { httpMetadata: { contentType: "application/json" } });
async function listDocuments<T>(env: Bindings, prefix: string): Promise<T[]> {
  const documents: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) {
      const document = await readDocument<T>(env, object.key);
      if (document) documents.push(document);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return documents;
}
const newestFirst = (first: { creado?: number }, second: { creado?: number }) =>
  (second.creado || 0) - (first.creado || 0);
const scriptList = async (env: Bindings): Promise<ScriptSummary[]> =>
  (await listDocuments<Script>(env, PRE_SCRIPTS)).sort(newestFirst).map(scriptSummary);

const notFound = (c: Context<ReloopEnv>) => sendJsonStatus(c, { error: "No encontrado" }, 404);
const keyOf = (kind: string, id: string) => `${kind === "scripts" ? PRE_SCRIPTS : PRE_STYLES}${id}.json`;
/** The script or style id of the path, or a 404 «No encontrado» (as for any other route of these). */
function documentPath(c: Context<ReloopEnv>): { kind: "scripts" | "styles"; id: string } {
  const kind = c.req.param("kind");
  const id = c.req.param("id") ?? "";
  if ((kind !== "scripts" && kind !== "styles") || !isScriptId(id)) fail(404, "No encontrado");
  return { kind, id };
}

/** The id of the script of the path, or a 404 «No encontrado». */
function scriptIdOf(c: Context<ReloopEnv>): string {
  const id = c.req.param("id") ?? "";
  if (!isScriptId(id)) fail(404, "No encontrado");
  return id;
}

/** `{ids}` of the trash actions: valid script ids, up to 200. */
function trashIds(body: Record<string, unknown>): string[] {
  return (Array.isArray(body.ids) ? body.ids : [])
    .filter((id): id is string => typeof id === "string" && isScriptId(id))
    .slice(0, 200);
}

export const preproductionRoutes = new Hono<ReloopEnv>()
  .use("/api/preproduction", onlyOnTheComputer, requireOwner)
  .use("/api/preproduction/*", onlyOnTheComputer, requireOwner)
  // El lector independiente recibe solo lo necesario para identificar el guion y la apertura.
  .get("/api/preproduction/forecast-options/:vid", async (c) => {
    const vid = c.req.param("vid");
    const scripts = await listDocuments<Script>(c.env, PRE_SCRIPTS);
    return sendJson(
      c,
      scripts.sort(newestFirst).map((script) => ({
        id: script.id,
        titulo: script.titulo,
        editado: script.editado,
        recorded: scriptSummary(script).recording?.videoIds.includes(vid) ?? false,
        openings: [script.ganchos[0], ...(script.variantes ?? [])].map(({ dice }) => dice),
      })),
    );
  })
  .get("/api/preproduction", async (c) => {
    const [scripts, styles, pace] = await Promise.all([
      listDocuments<Script>(c.env, PRE_SCRIPTS),
      listDocuments<Style>(c.env, PRE_STYLES),
      readDocument<PaceRecord>(c.env, PACE_KEY),
    ]);
    return sendJson(c, {
      guiones: scripts.sort(newestFirst).map(scriptSummary),
      ritmo: pace,
      ritmoPorDefecto: DEFAULT_PACE,
      estilos: styles.sort(newestFirst).map(styleSummary),
    });
  })
  .put("/api/preproduction/pace", jsonBody<{ valor: number; fuente?: string }>(), async (c) => {
    const pace = cleanPace(parsedOrThrow(c.req.valid("json")));
    await writeDocument(c.env, PACE_KEY, pace);
    return sendJson(c, pace);
  })
  .delete("/api/preproduction/pace", async (c) => {
    await c.env.VIDEOS.delete(PACE_KEY);
    return sendJson(c, { ok: true as const });
  })
  // the trash: deleted scripts stay 7 days and can be recovered
  .post("/api/preproduction/delete", jsonBody<{ ids: string[] }>(), async (c) => {
    const ids = trashIds(objectOrEmpty(c.req.valid("json")));
    const now = Date.now() / 1000;
    let moved = 0;
    for (const id of ids) {
      const script = await readDocument<Script>(c.env, `${PRE_SCRIPTS}${id}.json`);
      if (!script) continue;
      script.borrado = now;
      await writeDocument(c.env, `${PRE_TRASH}${id}.json`, script);
      await c.env.VIDEOS.delete(`${PRE_SCRIPTS}${id}.json`);
      moved++;
    }
    for (const trashed of await listDocuments<Script>(c.env, PRE_TRASH)) {
      if (trashed.id && (trashed.borrado || 0) < now - TRASH_SECONDS) {
        // a script saved again with the same id (`save --id`) is alive: the files are its, not the trash copy's
        if (!(await c.env.VIDEOS.head(`${PRE_SCRIPTS}${trashed.id}.json`))) {
          await deleteScriptFiles(c.env, trashed.id);
          await deleteHistory(c.env, "scripts", trashed.id);
          await deleteVerdicts(c.env, trashed.id);
          await deleteSignals(c.env, trashed.id);
          await deleteScriptChat(c.env, trashed.id);
        }
        await c.env.VIDEOS.delete(`${PRE_TRASH}${trashed.id}.json`);
      }
    }
    return sendJson(c, { ok: true as const, borrados: moved, guiones: await scriptList(c.env) });
  })
  .post("/api/preproduction/restore", jsonBody<{ ids: string[] }>(), async (c) => {
    const ids = trashIds(objectOrEmpty(c.req.valid("json")));
    let moved = 0;
    for (const id of ids) {
      const script = await readDocument<Script>(c.env, `${PRE_TRASH}${id}.json`);
      if (!script || (await c.env.VIDEOS.head(`${PRE_SCRIPTS}${id}.json`))) continue;
      delete script.borrado;
      await writeDocument(c.env, `${PRE_SCRIPTS}${id}.json`, script);
      await c.env.VIDEOS.delete(`${PRE_TRASH}${id}.json`);
      moved++;
    }
    return sendJson(c, { ok: true as const, restaurados: moved, guiones: await scriptList(c.env) });
  })
  // the files of «Recursos para compartir»: uploaded (the script lists them afterwards) and served to see and download
  .post("/api/preproduction/scripts/:id/files", queryOf<{ name?: string }>(), async (c) => {
    const id = scriptIdOf(c);
    refuseHeavyFile(Number(c.req.header("content-length")) || 0);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return sendJson(c, await storeScriptFile(c.env, id, c.req.query("name") ?? "", bytes));
  })
  .get("/api/preproduction/scripts/:id/files/:fileId", async (c) => {
    const id = scriptIdOf(c);
    const fileId = c.req.param("fileId") ?? "";
    if (!isFileId(fileId)) fail(404, "No encontrado");
    const script = await readDocument<Script>(c.env, keyOf("scripts", id));
    if (!script) fail(404, MISSING_SCRIPT);
    const file = script.recursos?.archivos.find((listed) => listed.id === fileId);
    if (!file) fail(404, "Ese archivo no está en el guion (¿lo quitaste?)");
    const stored = await c.env.VIDEOS.get(fileKey(id, fileId));
    if (!stored) fail(404, "Ese archivo ya no está guardado: subilo de nuevo desde el guion");
    const headers: Record<string, string> = {
      "content-type": file.tipo,
      "content-length": String(stored.size),
      "content-disposition": contentDispositionOf(file.nombre, !!c.req.query("download")),
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=300",
    };
    // an image never runs as a page (a PDF does not take a sandbox: Chrome's viewer refuses it)
    if (file.tipo.startsWith("image/")) headers["content-security-policy"] = "default-src 'none'; sandbox";
    return c.body(stored.body as never, 200, headers);
  })
  // the videos that came out of it, and which one was published
  .get("/api/preproduction/scripts/:id/cuts", async (c) => {
    const script = await readDocument<Script>(c.env, keyOf("scripts", scriptIdOf(c)));
    if (!script) fail(404, MISSING_SCRIPT);
    return sendJson(c, await cutsOf(c.env, script));
  })
  // the independent readings: which version each verdict belongs to
  .get("/api/preproduction/scripts/:id/verdicts", async (c) => {
    const script = await readDocument<Script>(c.env, keyOf("scripts", scriptIdOf(c)));
    if (!script) fail(404, MISSING_SCRIPT);
    // with `draft`, the versions of the text that was saved then: someone may have edited it since
    const draft = c.req.query("draft");
    return sendJson(c, await verdictsOf(c.env, draft ? await scriptOfDraft(c.env, script, draft) : script));
  })
  .post("/api/preproduction/scripts/:id/verdicts", jsonBody<VerdictRequest>(), async (c) => {
    const id = scriptIdOf(c);
    const script = await readDocument<Script>(c.env, keyOf("scripts", id));
    if (!script) fail(404, MISSING_SCRIPT);
    const sent = parsedOrThrow(c.req.valid("json"));
    const read = await readText(c.env, script, sent);
    const verdict = checkedVerdict(sent, read.versions, read.text);
    const revision = read.revision ?? (await confirmRevision(c.env, "scripts", script, savedAt(script)));
    const saved = await saveVerdict(c.env, id, verdict, revision.number, readAtOf(sent) ?? read.revision?.at ?? null);
    return sendJson(c, { ...saved, late: read.revision !== null } satisfies KeptVerdict);
  })
  // what the kit suggests cutting in the version it just saved
  .post("/api/preproduction/scripts/:id/signals", jsonBody<SignalsRequest>(), async (c) => {
    const id = scriptIdOf(c);
    const script = await readDocument<Script>(c.env, keyOf("scripts", id));
    if (!script) fail(404, MISSING_SCRIPT);
    await saveSignals(c.env, id, checkedSignals(parsedOrThrow(c.req.valid("json")), script, await versionsOf(script)));
    return sendJson(c, await verdictsOf(c.env, script));
  })
  .get("/api/preproduction/:kind/:id", async (c) => {
    const { kind, id } = documentPath(c);
    const document = await readDocument<Script | Style>(c.env, keyOf(kind, id));
    if (!document) fail(404, MISSING_SCRIPT);
    return sendJson(c, document);
  })
  // what Claude sends (preproduction.py): the whole script or style, checked
  .put("/api/preproduction/:kind/:id", jsonBody<Record<string, unknown>>(), async (c) => {
    const { kind, id } = documentPath(c);
    const body = parsedOrThrow(c.req.valid("json"));
    const key = keyOf(kind, id);
    const existing = await readDocument<Script & Style>(c.env, key);
    // a style is plain; a script is written only if no other save crossed it (see `changeScript`)
    const checkedStyle = kind === "styles" ? newStyle(body, id, existing as Style | null) : null;
    // a body that is wrong, or that lists a file that is not uploaded, answers 400 before any effect (the idea's)
    const signature = signatureOf(c.req);
    if (kind === "scripts") {
      const candidate = newScript(body, id, existing);
      if (signature.author === "claude") checkAssistantSave(existing, candidate);
      await settleScriptFiles(c.env, candidate);
    }
    // «Crear guion» on Series: the episode it says it comes from must be there (one kept from an earlier save is not
    // checked again: its series may have been deleted since). Before the idea's effect: a script that is refused
    // leaves everything as it was
    const sentEpisode =
      kind === "scripts" && isPlainObject(body) && typeof body.episodio_id === "string" ? body.episodio_id.trim() : "";
    if (
      sentEpisode &&
      sentEpisode !== (existing as Script | null)?.episodio_id &&
      !(await episodeExists(c.env, sentEpisode))
    )
      fail(404, `Ese episodio no existe en Series (¿borraste la serie?): ${sentEpisode.slice(0, 40)}`);
    // «Crear guion» on Ideas: the idea it says it comes from must be there, and a new one goes «doing» (one kept from
    // an earlier save is not checked again: the idea may have been deleted since)
    const sentIdea =
      kind === "scripts" && isPlainObject(body) && typeof body.idea_id === "string" ? body.idea_id.trim() : "";
    if (sentIdea && !(await readIdeas(c.env)).some((idea) => idea.id === sentIdea)) {
      fail(404, missingScriptIdea(sentIdea));
    }
    const source =
      sentIdea &&
      sentIdea !== existing?.idea_id &&
      isPlainObject(body) &&
      typeof body.idea_draft === "string" &&
      body.idea_draft
        ? await revisionOfDraft(c.env, "ideas", sentIdea, body.idea_draft)
        : null;
    if (checkedStyle) {
      await writeDocument(c.env, key, checkedStyle);
      return sendJson(c, checkedStyle);
    }
    const saved = await changeScript(c.env, id, (current) => newScript(body, id, current, source?.number), signature);
    // what Claude sends is a whole version; what the page saves by itself is still the person's draft
    if (signature.author === "claude") await confirmRevision(c.env, "scripts", saved, savedAt(saved));
    // Un rechazo al reintentar la escritura no debe marcar una idea como empezada.
    if (sentIdea) {
      try {
        await startIdeaForScript(c.env, sentIdea, new Date().toISOString());
      } catch (error) {
        console.error("preproduction:startIdeaForScript falló después de guardar el guion", error);
        return sendJson(c, {
          ...saved,
          aviso_idea: "El guion se guardó, pero no se pudo actualizar la idea. Verificá su estado en Ideas.",
        });
      }
    }
    return sendJson(c, saved);
  })
  // 28/11/2026: a script goes to the trash as it does from the page (restored with /api/preproduction/restore); a style is deleted
  .delete("/api/preproduction/:kind/:id", async (c) => {
    const { kind, id } = documentPath(c);
    const key = keyOf(kind, id);
    const existing = await readDocument<Script>(c.env, key);
    if (kind === "scripts" && existing) {
      existing.borrado = Date.now() / 1000;
      await writeDocument(c.env, `${PRE_TRASH}${id}.json`, existing);
    }
    await c.env.VIDEOS.delete(key);
    return sendJson(c, { ok: true as const, papelera: kind === "scripts" });
  })
  // what you change on the page: the chosen hook, the texts, the extra hooks and the status
  .post("/api/preproduction/:kind/:id", jsonBody<ScriptEdit>(), async (c) => {
    const { kind, id } = documentPath(c);
    if (kind !== "scripts") fail(404, "No encontrado");
    const body = parsedOrThrow(c.req.valid("json"));
    const edit = isPlainObject(body) ? body : {};
    // 28/11/2026: the page sends the «editado» it had; if Claude (or another tab) saved in between, it is not
    // overwritten, not even by a save that lands while this one is being written (`changeScript`)
    const saved = await changeScript(
      c.env,
      id,
      (existing) => {
        if (!existing) fail(404, MISSING_SCRIPT);
        if (
          edit.editado_base != null &&
          existing.editado != null &&
          Math.abs(Number(edit.editado_base) - existing.editado) > 1e-3
        ) {
          fail(409, "El guion cambió mientras lo editabas (lo guardó Claude u otra pestaña)", {
            conflicto: true,
            guion: existing,
          });
        }
        return editScript(existing, edit);
      },
      signatureOf(c.req),
    );
    return sendJson(c, saved);
  })
  .all("/api/preproduction", notFound)
  .all("/api/preproduction/*", notFound)
  .onError((caughtError, c) => {
    if (caughtError instanceof ApiFailure) return sendJsonStatus(c, caughtError.body, caughtError.status);
    console.error(`preproduction: ${c.req.method} ${new URL(c.req.url).pathname} falló`, caughtError);
    return sendJsonStatus(c, { error: String((caughtError && caughtError.message) || caughtError).slice(0, 300) }, 400);
  });
