// @vitest-environment node
/** What the person noticed about an opening, over the real server and a real bucket. */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { OpeningNote } from "../../web/src/comun/opening-notes.ts";
import type { DocumentHistory } from "../../web/src/comun/revisions.ts";
import { readOpeningNotes } from "../../web/src/server/storage/opening-notes.ts";
import { deleteHistory } from "../../web/src/server/storage/revisions.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "ERROR: una nota de escucha no quedó como se escribió. POR QUÉ: separa lo que se entiende por la voz de lo que suma la " +
  "imagen de una apertura exacta, sin tocar el guion. CÓMO: revisá server/storage/opening-notes.ts.";
let reloop: TestServer;
beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});
const asClaude = { "x-reloop-author": "claude" };
const OPENING = "¿Cuál es la última?";
let scripts = 0;
async function newScript(): Promise<string> {
  scripts += 1;
  const id = `20261229-07000${scripts}`;
  const [status] = await reloop.json("PUT", `/api/preproduction/scripts/${id}`, {
    json: { titulo: "Dos planillas", ganchos: [{ dice: OPENING }], partes: [{ texto: "Compará la hora." }] },
    headers: asClaude,
  });
  expect(status, `${guide}`).toBe(200);
  return id;
}
const pathOf = (id: string) => `/api/preproduction/scripts/${id}/opening-notes`;
const write = (id: string, json: object, headers = {}) =>
  reloop.json<{ notes: OpeningNote[]; error?: string }>("PUT", pathOf(id), { json, headers });
const notesOf = async (id: string) => (await reloop.json<{ notes: OpeningNote[] }>("GET", pathOf(id)))[1].notes;

it("keeps the voice and the image apart, for those exact words, without making a version", async () => {
  const id = await newScript();
  const history = async () => (await reloop.json<DocumentHistory>("GET", `/api/history/scripts/${id}`))[1];
  const before = await history();
  await Promise.all([
    write(id, { opening: OPENING, voice: " Hay dos planillas. " }),
    write(id, { opening: OPENING, image: "Se ve cuál es." }),
    write(id, { opening: "Otra", voice: "No se entiende sola." }),
  ]);
  const notes = await notesOf(id);
  expect(notes, `${guide}`).toHaveLength(2);
  expect(notes, `${guide}`).toContainEqual({ opening: OPENING, voice: "Hay dos planillas.", image: "Se ve cuál es." });
  expect(await history(), `${guide}`).toEqual(before);
  await write(id, { opening: "Otra", voice: "" });
  expect(
    (await notesOf(id)).map(({ opening }) => opening),
    `${guide}`,
  ).toEqual([OPENING]);
});

it.each([
  ["nothing", {}, 400],
  ["no opening", { voice: "Algo" }, 400],
  ["an opening alone", { opening: OPENING }, 400],
  ["a note that is too long", { opening: OPENING, voice: "a".repeat(501) }, 400],
  ["a note that is not words", { opening: OPENING, image: 3 }, 400],
])("refuses %s", async (_name, sent, expected) => {
  const id = await newScript();
  expect((await write(id, sent))[0], `${guide}`).toBe(expected);
  expect(await notesOf(id), `${guide}`).toEqual([]);
});

it("only the person writes them, of a script that exists, and they go away with it", async () => {
  const id = await newScript();
  expect((await write(id, { opening: OPENING, voice: "Algo" }, asClaude))[0], `${guide}`).toBe(403);
  expect((await write("20261229-079999", { opening: OPENING, voice: "Algo" }))[0], `${guide}`).toBe(404);
  await write(id, { opening: OPENING, voice: "Algo" });
  const env = { VIDEOS: reloop.bucket } as never;
  await deleteHistory(env, "scripts", id);
  expect(await readOpeningNotes(env, id), `${guide}`).toEqual([]);
});
