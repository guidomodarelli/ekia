/** What the person noticed about each opening of a script after listening to it. Only on the computer, for the owner. */
import type { Context } from "hono";
import { Hono } from "hono";
import type { OpeningNoteChange } from "../../comun/opening-notes.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrEmpty, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { changeOpeningNote, checkedOpeningNote, readOpeningNotes } from "../storage/opening-notes.ts";
import { isScriptId } from "../storage/preproduction.ts";
import { signatureOf } from "../storage/revisions.ts";
import { scriptKey } from "../storage/script-documents.ts";

const PATH = "/api/preproduction/scripts/:id/opening-notes";

async function existingScript(c: Context<ReloopEnv>): Promise<string> {
  const id = c.req.param("id") ?? "";
  return isScriptId(id) && (await c.env.VIDEOS.head(scriptKey(id)))
    ? id
    : fail(404, "Ese guion no existe o está en la papelera.");
}

export const openingNoteRoutes = new Hono<ReloopEnv>()
  .use(PATH, onlyOnTheComputer, requireOwner)
  .get(PATH, async (c) => sendJson(c, { notes: await readOpeningNotes(c.env, await existingScript(c)) }))
  .put(PATH, jsonBody<OpeningNoteChange>(), async (c) => {
    const id = await existingScript(c);
    if (signatureOf(c.req).author === "claude") fail(403, "Estas notas las escribe la persona después de escuchar.");
    const change = checkedOpeningNote(objectOrEmpty(c.req.valid("json")));
    return sendJson(c, { notes: await changeOpeningNote(c.env, id, change) });
  });
