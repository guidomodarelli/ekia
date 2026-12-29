// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { replaces, type Results } from "../../web/src/comun/outcomes.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "POR QUÉ: la persona sube la captura, Claude lee los números y nada se guarda hasta que los confirma. CÓMO: revisá storage/outcome-captures.ts, routes/outcomes.ts y el tipo results en production/jobs.ts.";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
  await server.json("PUT", "/api/watch", { json: { enabled: true } });
});
afterAll(async () => {
  await server.stop();
});

const upload = (vid: string, bytes: Uint8Array = PNG) =>
  server.json<{ id: string }>("POST", `/api/outcomes/${vid}/captures`, { body: bytes as BodyInit });
const jobUrl = (index: number) => "/api/production/jobs/" + String(index).padStart(16, "a");
const requestFor = (vid: string, captures: unknown) => ({
  projectId: "video:" + vid,
  request: "Leé los números de la captura",
  kind: "results",
  resources: ["video:" + vid],
  captures,
  mode: "auto",
});
const claim = async (url: string) =>
  (await server.json<{ lease: string }>("POST", url + "/claim", { json: { agent: "claude", mode: "auto" } }))[1].lease;

it("keeps an image of the video, answers it back and refuses anything else", async () => {
  const vid = await addVideo(server);
  const [status, { id }] = await upload(vid);
  expect(status, `ERROR: no se pudo subir la captura. ${guide}`).toBe(200);
  expect((await upload(vid))[1].id, `ERROR: la misma captura quedó dos veces. ${guide}`).toBe(id);
  const response = await server.request("GET", `/api/outcomes/${vid}/captures/${id}`);
  expect([response.status, response.headers.get("content-type")]).toEqual([200, "image/png"]);
  expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG);
  expect((await upload(vid, new TextEncoder().encode("<svg onload=alert(1)>")))[0]).toBe(400);
  expect((await upload(vid, new Uint8Array()))[0]).toBe(400);
  expect((await upload("abcdef0123"))[0]).toBe(404);
  expect((await server.json("GET", `/api/outcomes/${vid}/captures/${"0".repeat(32)}`))[0]).toBe(404);
});

it("keeps the table a network exports, and never a page or bytes that are not text", async () => {
  const vid = await addVideo(server);
  const table = "Fecha;Reproducciones\n2026-12-04;900\n";
  const wide = new Uint8Array([
    0xff,
    0xfe,
    ...new Uint8Array(new Uint16Array([...table].map((c) => c.charCodeAt(0))).buffer),
  ]);
  for (const bytes of [new TextEncoder().encode(table), wide]) {
    const [status, { id }] = await upload(vid, bytes);
    expect(status, `ERROR: no se pudo subir el archivo exportado. ${guide}`).toBe(200);
    const response = await server.request("GET", `/api/outcomes/${vid}/captures/${id}`);
    expect(response.headers.get("content-type")).toBe("text/csv");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
  for (const text of ["<html>,\n<script>alert(1)</script>", "una sola línea, sin filas", "a\0,b\n1,2"])
    expect((await upload(vid, new TextEncoder().encode(text)))[0], `ERROR: aceptó ${text}. ${guide}`).toBe(400);
  expect((await upload(vid, new Uint8Array([0xff, 0xfd, 0x2c, 0x0a, 0x31])))[0]).toBe(400);
});

it("goes away with its video when the trash is emptied", async () => {
  const vid = await addVideo(server);
  await upload(vid);
  await server.json("DELETE", "/api/videos/" + vid);
  await server.json("POST", "/api/videos/bulk", { json: { vids: [vid], action: "purge" } });
  const left = await server.bucket.list({ prefix: "captures/" + vid });
  expect(left.objects, `ERROR: quedó la captura de un video borrado. ${guide}`).toEqual([]);
});

it("asks for a video and at least one stored capture, only in this kind of request", async () => {
  const vid = await addVideo(server);
  const { id } = (await upload(vid))[1];
  const create = async (body: unknown) => (await server.json("PUT", jobUrl(1), { json: body }))[0];
  for (const captures of [undefined, [], ["x"], [id, id], "todas"])
    expect(await create(requestFor(vid, captures)), `ERROR: aceptó ${JSON.stringify(captures)}. ${guide}`).toBe(400);
  expect(await create(requestFor(vid, ["0".repeat(32)]))).toBe(422);
  expect(await create({ ...requestFor(vid, [id]), resources: [] })).toBe(400);
  expect(await create({ ...requestFor(vid, [id]), kind: "freeform" })).toBe(400);
});

it("hands the captures to Claude and brings the numbers back without saving them as a result", async () => {
  const vid = await addVideo(server);
  const { id } = (await upload(vid))[1];
  const url = jobUrl(2);
  expect((await server.json("PUT", url, { json: requestFor(vid, [id]) }))[1]).toMatchObject({ captures: [id] });
  const lease = await claim(url);
  const report = (event: string, metrics?: unknown) =>
    server.json("POST", url + "/report", { json: { lease, event, message: "Leí la captura.", outputs: [], metrics } });
  expect((await report("complete"))[0], `ERROR: terminó sin números. ${guide}`).toBe(422);
  expect((await report("complete", { views: -1 }))[0], `ERROR: aceptó un número imposible. ${guide}`).toBe(422);
  expect(
    (await report("complete", { views: 1200, likes: 84 }))[1],
    `ERROR: se perdieron los números. ${guide}`,
  ).toMatchObject({ state: "completed", metrics: { views: 1200, likes: 84 } });
  expect(
    (await server.json("GET", "/api/outcomes/" + vid))[1].history,
    `ERROR: se guardó sin confirmar. ${guide}`,
  ).toEqual([]);
  const job = url.split("/").at(-1);
  const sent = { revision: 0, values: { views: 1200, likes: 90 }, job };
  expect((await server.json("PUT", "/api/outcomes/" + vid, { json: { ...sent, job: "../x" } }))[0]).toBe(400);
  expect((await server.json("PUT", "/api/outcomes/" + vid, { json: sent }))[1]).toMatchObject({ job });
});

it("the same capture sent another day corrects its measurement, and never adds a day nobody measured", async () => {
  const vid = await addVideo(server);
  const { id } = (await upload(vid))[1];
  const other = (await upload(vid, new Uint8Array([...PNG, 5])))[1].id;
  const order = async (index: number, captures: string[]) => {
    expect((await server.json("PUT", jobUrl(index), { json: requestFor(vid, captures) }))[0]).toBe(200);
    return jobUrl(index).split("/").at(-1);
  };
  const confirm = (revision: number, job: string | undefined, values: object) =>
    server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values: { source: "capture", ...values }, job } });
  const history = async () => (await server.json<Results>("GET", "/api/outcomes/" + vid))[1].history;
  const days = { capturedAt: "2026-12-04", views: 900 };
  expect((await confirm(0, await order(11, [id]), days))[1]).toMatchObject({ revision: 1, captures: [id] });

  // the same numbers of the same day: nothing new
  expect((await confirm(1, await order(12, [id]), days))[1]).toMatchObject({ revision: 1, captures: [id] });
  expect(await history(), `ERROR: la misma captura quedó dos veces. ${guide}`).toHaveLength(1);

  // with another day it tells the same measurement again
  const again = await confirm(1, await order(13, [id]), { capturedAt: "2026-12-08", views: 900 });
  expect(again[1], `ERROR: una captura vieja pasó por otro momento. ${guide}`).toMatchObject({ corrects: 1 });
  const [last, first] = await history();
  expect(replaces(last!, first!)).toBe(true);

  // another capture is another measurement, and a request of another video does not lend its files
  const next = await confirm(2, await order(14, [other]), { capturedAt: "2026-12-09", views: 1000 });
  expect(next[1]).toMatchObject({ revision: 3, captures: [other] });
  expect(next[1]).not.toHaveProperty("corrects");
  const stranger = await addVideo(server);
  const [status, saved] = await server.json("PUT", "/api/outcomes/" + stranger, {
    json: { revision: 0, values: days, job: jobUrl(11).split("/").at(-1) },
  });
  expect(status).toBe(200);
  expect(saved).not.toHaveProperty("captures");
});
