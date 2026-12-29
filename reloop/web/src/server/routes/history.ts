/**
 * The history of an idea or a script (`comun/revisions.ts`): the list of its confirmed revisions with the draft over
 * them, one revision with its text, and «Guardar versión», which confirms what is on the page.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import { DOCUMENT_KINDS, type DocumentHistory, type DocumentKind } from "../../comun/revisions.ts";
import type { ReloopEnv } from "../env.ts";
import { fail, sendJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { MISSING_IDEA, readIdeas } from "../storage/ideas.ts";
import { isScriptId, type Script } from "../storage/preproduction.ts";
import {
  confirmRevision,
  contentOf,
  lastRevision,
  listRevisions,
  readRevision,
  sameContent,
  type TrackedDocument,
} from "../storage/revisions.ts";
import { savedAt, scriptKey } from "../storage/script-documents.ts";

const MISSING_SCRIPT = "Ese guion no existe (¿lo borraste?)";
const MISSING_REVISION = "Esa versión no está en el historial. Volvé a abrir la lista de versiones.";

/** The live document of the path and when it was saved. @throws a 404 when it is not there. */
async function liveDocument(
  c: Context<ReloopEnv>,
): Promise<{ kind: DocumentKind; document: TrackedDocument; at: string }> {
  const kind = DOCUMENT_KINDS.find((known) => known === c.req.param("kind"));
  const id = c.req.param("id") ?? "";
  if (kind === "ideas") {
    const idea = (await readIdeas(c.env)).find((known) => known.id === id);
    return idea ? { kind, document: idea, at: idea.updatedAt } : fail(404, MISSING_IDEA);
  }
  if (kind !== "scripts") return fail(404, "No encontrado");
  const stored = isScriptId(id) ? await c.env.VIDEOS.get(scriptKey(id)) : null;
  if (!stored) return fail(404, MISSING_SCRIPT);
  const script = await stored.json<Script>();
  return { kind, document: script, at: savedAt(script) };
}

export const historyRoutes = new Hono<ReloopEnv>()
  .use("/api/history/*", onlyOnTheComputer, requireOwner)
  .get("/api/history/:kind/:id", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    const content = contentOf(kind, document);
    const last = await lastRevision(c.env, kind, document.id);
    const history: DocumentHistory = {
      document: { kind, id: document.id },
      draft:
        last && sameContent(last.content, content)
          ? null
          : {
              author: document.draft?.author ?? null,
              origin: document.draft?.origin ?? "edit",
              base: document.draft ? document.draft.base : (last?.number ?? null),
              at: document.draft?.at ?? at,
              content,
            },
      revisions: await listRevisions(c.env, kind, document.id),
    };
    return sendJson(c, history);
  })
  .post("/api/history/:kind/:id", async (c) => {
    const { kind, document, at } = await liveDocument(c);
    return sendJson(c, await confirmRevision(c.env, kind, document, at));
  })
  .get("/api/history/:kind/:id/:number", async (c) => {
    const { kind, document } = await liveDocument(c);
    const number = Number(c.req.param("number"));
    const revision =
      Number.isInteger(number) && number > 0 ? await readRevision(c.env, kind, document.id, number) : null;
    return sendJson(c, revision ?? fail(404, MISSING_REVISION));
  });
