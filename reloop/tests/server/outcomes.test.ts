// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Results } from "../../web/src/comun/outcomes.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

const guide =
  "POR QUÉ: la persona solo anota los números que ve en la red y los compara con sus otros videos. CÓMO: revisá comun/outcomes.ts, storage/outcomes.ts y routes/outcomes.ts.";
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});
const sample = { views: 1200, likes: 0, averageSeconds: 7.5 };
const save = (vid: string, revision: number, values: unknown) =>
  server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values } });

it("stores only the numbers, keeps zeros and rejects a stale write", async () => {
  const vid = await addVideo(server);
  const path = "/api/outcomes/" + vid;
  expect((await server.json("GET", path))[1]).toMatchObject({ history: [] });
  expect((await save(vid, 0, sample))[0], `ERROR: pidió más que los números. ${guide}`).toBe(200);
  expect((await save(vid, 0, sample))[0]).toBe(409);
  expect((await save(vid, 1, { ...sample, likes: 9 }))[0]).toBe(200);
  expect((await server.json("GET", path))[1]).toMatchObject({
    history: [
      { revision: 2, values: { ...sample, likes: 9 } },
      { revision: 1, values: sample },
    ],
  });
});

it("keeps the campaign, the ads and the curve when the person has them, each one on its own", async () => {
  for (const values of [
    { views: 1, campaign: "Invierno" },
    { views: 1, from: "2026-12-01" },
    { ctr: 1.8, conversion: 2.2, costPerCustomer: 14.5, currency: "ARS" },
    { retentionBySecond: [94, null, 42], audience: "Nuevos", from: "2026-12-01", to: "2026-12-07" },
  ]) {
    const vid = await addVideo(server);
    const [status, saved] = await save(vid, 0, values);
    expect([status, saved.values], `ERROR: no guardó ${JSON.stringify(values)}. ${guide}`).toEqual([200, values]);
  }
});

it("compares with every other measured video, the last one measured first, and never with one in the trash", async () => {
  const [first, second, third] = [await addVideo(server), await addVideo(server), await addVideo(server)];
  for (const [vid, views] of [
    [first, 1],
    [second, 2],
    [third, 3],
  ] as const)
    expect((await save(vid, 0, { views }))[0]).toBe(200);
  const peers = async () =>
    (await server.json<Results>("GET", "/api/outcomes/" + first))[1].comparable.map((item) => item.vid);
  expect((await peers()).slice(0, 2), `ERROR: faltan videos para comparar. ${guide}`).toEqual([third, second]);
  expect((await server.json("DELETE", "/api/videos/" + third))[0]).toBe(200);
  expect(await peers(), `ERROR: comparó con un video de la papelera. ${guide}`).not.toContain(third);
});

it("validates metrics, existence and concurrent first writes", async () => {
  const vid = await addVideo(server);
  expect((await save("abcdef0123", 0, sample))[0]).toBe(404);
  for (const values of [
    {},
    { completion: 110 },
    { shares: -1 },
    { views: 0.5 },
    { completion: "0" },
    { views: 1, color: "A" },
    { campaign: "A" },
    { views: 1, campaign: " " },
    { views: 1, to: "2026-02-30" },
    { views: 1, from: "2026-12-01", to: "2026-11-01" },
    { ctr: 110 },
    { costPerCustomer: 5 },
    { retentionBySecond: [null, 101] },
  ])
    expect((await save(vid, 0, values))[0], `ERROR: aceptó ${JSON.stringify(values)}. ${guide}`).toBe(400);
  const responses = await Promise.all([save(vid, 0, sample), save(vid, 0, { ...sample, shares: 5 })]);
  expect(responses.map(([status]) => status).sort()).toEqual([200, 409]);
});

it("shows at most twenty videos to compare and says there are more", async () => {
  const vid = await addVideo(server);
  expect((await save(vid, 0, sample))[0]).toBe(200);
  for (let index = 0; index < 21; index++) expect((await save(await addVideo(server), 0, sample))[0]).toBe(200);
  const [status, response] = await server.json("GET", "/api/outcomes/" + vid);
  expect(status).toBe(200);
  expect(response.comparable).toHaveLength(20);
  expect(response.truncated).toBe(true);
});

it("says which context field is too long, how long it is and how much goes", async () => {
  const [status, answer] = await save(await addVideo(server), 0, { views: 1, campaign: "c".repeat(101) });
  expect([status, answer["error"]], `ERROR: el rechazo no dice cuánto sobra. ${guide}`).toEqual([
    400,
    "Campaña tiene 101 caracteres y se admiten hasta 100: acortá el texto",
  ]);
});
