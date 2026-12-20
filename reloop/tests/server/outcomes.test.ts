// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});
const sample = {
  campaign: "A",
  audience: "Nuevos",
  from: "2026-11-01",
  to: "2026-11-05",
  shares: 0,
  retentionBySecond: [88, null, 0],
};
const save = (vid: string, revision: number, values: unknown) =>
  server.json("PUT", "/api/outcomes/" + vid, { json: { revision, values } });

it("stores zeros, rejects stale writes and compares only current matching outcomes", async () => {
  const first = await addVideo(server),
    second = await addVideo(server);
  const path = "/api/outcomes/" + first;
  expect(await server.json("GET", path)).toEqual([200, { history: [], comparable: [] }]);
  expect((await save(first, 0, sample))[0]).toBe(200);
  expect((await save(second, 0, { ...sample, shares: 7 }))[0]).toBe(200);
  expect((await save(first, 0, sample))[0]).toBe(409);
  expect((await server.json("GET", path))[1]).toMatchObject({
    history: [{ revision: 1, values: sample }],
    comparable: [{ vid: second, values: { shares: 7 } }],
  });
  for (const changed of [{ campaign: "B" }, { audience: "Otros" }, { to: "2026-11-06" }]) {
    const revision = changed.campaign ? 1 : changed.audience ? 2 : 3;
    expect((await save(second, revision, { ...sample, ...changed }))[0]).toBe(200);
    expect((await server.json("GET", path))[1]).toMatchObject({ comparable: [] });
  }
  expect((await server.json("GET", "/api/outcomes/" + second))[1]).toMatchObject({
    history: [{ revision: 4 }, { revision: 3 }, { revision: 2 }, { revision: 1 }],
  });
});
it("validates metrics, dates, existence and concurrent first writes", async () => {
  const vid = await addVideo(server);
  expect((await save("abcdef0123", 0, sample))[0]).toBe(404);
  for (const change of [
    { ctr: 110 },
    { shares: -1 },
    { shares: 0.5 },
    { completion: "0" },
    { retentionBySecond: [null, 101] },
    { campaign: " " },
    { to: "2026-02-30" },
    { from: "2026-12-01" },
    { unrecognized: 1 },
  ]) {
    expect((await save(vid, 0, { ...sample, ...change }))[0]).toBe(400);
  }
  const responses = await Promise.all([save(vid, 0, sample), save(vid, 0, { ...sample, shares: 5 })]);
  expect(responses.map(([status]) => status).sort()).toEqual([200, 409]);
});

it("bounds comparisons and handles long international labels without bloating metadata", async () => {
  const values = { ...sample, campaign: "🎞️".repeat(33), audience: "ツ".repeat(100) };
  const primary = await addVideo(server);
  expect((await save(primary, 0, values))[0]).toBe(200);
  for (let index = 0; index < 21; index++) {
    const peer = await addVideo(server);
    expect((await save(peer, 0, values))[0]).toBe(200);
  }
  const [status, response] = await server.json("GET", "/api/outcomes/" + primary);
  expect(status).toBe(200);
  expect(response.comparable).toHaveLength(20);
  expect(response.truncated).toBe(true);
});
