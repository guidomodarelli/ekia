// @vitest-environment node
/** The reference of a video over the real server: who enters it changes with what is saved. */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Outcome } from "../../web/src/comun/outcomes.ts";
import type { Reference } from "../../web/src/comun/references.ts";
import type { Script } from "../../web/src/server/storage/preproduction.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const values: Outcome = {
  platform: "instagram",
  account: "planillas",
  distribution: "organic",
  publishedAt: "2026-12-01",
  capturedAt: "2026-12-08",
};
async function addScript(id: string, extra: object): Promise<Script> {
  const json = {
    titulo: "Dos planillas",
    ganchos: [{ dice: "Abrí la última." }],
    partes: [{ texto: "Mirá." }],
    ...extra,
  };
  const [status, saved] = await server.json<Script>("PUT", "/api/preproduction/scripts/" + id, { json });
  expect(status).toBe(200);
  return saved;
}
async function addMeasured(script: Script, views: number, extra: Outcome = {}): Promise<string> {
  const vid = await addVideo(server);
  const forecast = { script: script.id, editado_base: script.editado, opening: 1, hypothesis: "Siguen.", seen: false };
  expect((await server.json("POST", "/api/forecasts/" + vid, { json: forecast }))[0]).toBe(200);
  await measure(vid, 0, { ...values, views, ...extra });
  return vid;
}
async function measure(vid: string, revision: number, sent: Outcome, corrects?: number): Promise<void> {
  const json = { revision, values: sent, ...(corrects ? { corrects } : {}) };
  expect((await server.json("PUT", "/api/outcomes/" + vid, { json }))[0]).toBe(200);
}
const referenceTo = async (vid: string) =>
  (await server.json<Reference | null>("GET", `/api/outcomes/${vid}/reference`))[1];

it("compares with the ones made for the same thing and follows every correction", async () => {
  const demo = await addScript("20261229-130000", { intencion: "educar", forma: "demo" });
  const sale = await addScript("20261229-130001", { intencion: "vender", forma: "demo" });
  const own = await addMeasured(demo, 500);
  expect(await referenceTo(await addVideo(server))).toBeNull();
  const peers = [];
  for (const views of [100, 200, 300, 400]) peers.push(await addMeasured(demo, views));
  await addMeasured(sale, 90_000);
  const promoted = await addMeasured(demo, 80_000, { distribution: "paid" });

  const few = (await referenceTo(own))!;
  expect([few.videos.length, few.metrics]).toEqual([4, []]);
  expect(few.leftOut).toEqual(
    expect.arrayContaining([
      { field: "intent", told: true, count: 1 },
      { field: "distribution", told: true, count: 1 },
    ]),
  );

  // the organic numbers of that publication are another measurement, next to the ones of the ad
  await measure(promoted, 1, { ...values, views: 250 });
  expect((await referenceTo(own))!.metrics).toEqual([
    { metric: "views", value: 500, median: 250, lowest: 100, highest: 400, videos: 5 },
  ]);
  await measure(promoted, 2, { ...values, views: 600 }, 2);
  expect((await referenceTo(own))!.metrics[0]).toMatchObject({ median: 300, highest: 600 });

  // one in the trash does not count
  expect((await server.json("DELETE", "/api/videos/" + peers[0]))[0]).toBe(200);
  expect((await referenceTo(own))!.metrics).toEqual([]);
});

it("takes from the script of now what it did not say the day of the forecast", async () => {
  const script = await addScript("20261229-130002", { intencion: "educar" });
  const vid = await addMeasured(script, 10);
  expect((await referenceTo(vid))!.missing).toEqual(["format"]);
  await server.json("POST", "/api/preproduction/scripts/" + script.id, { json: { forma: "lista" } });
  expect(await referenceTo(vid)).toMatchObject({ missing: [], format: "lista" });
});

it("keeps the numbers of the person private", async () => {
  const online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
  try {
    expect((await online.json("GET", "/api/outcomes/a1a1a1a1a1/reference"))[0]).toBe(401);
  } finally {
    await online.stop();
  }
});
