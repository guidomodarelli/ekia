// @vitest-environment node
/** Runs the durable production queue in the same Worker as the phone and the desktop. */
import { emptyBrief } from "../../web/src/comun/production/constants/brief.ts";
import { beforeAll, afterAll, it, describe, expect } from "vitest";
import { startTestServer, addVideo, type TestServer } from "./server-harness.ts";
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});

const jobs = "/api/production/jobs";
const id = "abcd1234abcd1234";
const jobUrl = jobs + "/" + id;
const request = { projectId: "project:" + id, request: "Prepará un reel", kind: "edit", resources: [], mode: "auto" };
const claim = async (url = jobUrl, agent = "claude") =>
  server.json<{ lease: string; job: { revision: number } }>("POST", url + "/claim", { json: { agent } });
const report = (lease: string, event: string, message: string, outputs: string[] = [], url = jobUrl) =>
  server.json("POST", url + "/report", { json: { lease, event, message, outputs } });
const command = (revision: number, action: string, url = jobUrl, text = "") =>
  server.json("PATCH", url, { json: { revision, action, text } });
describe("durable jobs", () => {
  it("deduplicates an uncertain request and rejects different data with the same key", async () => {
    const result = await server.json("PUT", jobUrl, { json: request });
    expect(result[0]).toBe(200);
    expect(result[1]).toMatchObject({ id, ...request, revision: 1, state: "queued", outputs: [] });
    expect(await server.json("PUT", jobUrl, { json: request })).toStrictEqual(result);
    expect((await server.json("PUT", jobUrl, { json: { ...request, request: "Otra" } }))[0]).toBe(409);
    expect((await server.json("GET", jobs))[1].jobs).toContainEqual(expect.objectContaining({ id, state: "queued" }));
    await command(1, "cancel");
  });
  it("never dispatches automatic work while the listener is off", async () => {
    const url = jobs + "/a111223344556677";
    await server.json("PUT", "/api/watch", { json: { enabled: false } });
    await server.json("PUT", url, { json: request });
    expect((await claim(url))[0]).toBe(409);
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    expect(await (await server.request("GET", "/api/watch/listen?since=1&claude=ready")).text()).toMatch(
      /^wait \d+ .*production:a111223344556677/,
    );
    await command(1, "cancel", url);
  });
  it("gives the job to one worker, keeps partial results and invalidates its lease on resume", async () => {
    const url = jobs + "/a222223344556677";
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    await server.json("PUT", url, { json: request });
    const attempts = await Promise.all([claim(url), claim(url)]);
    expect(attempts.map(([status]) => status).sort()).toStrictEqual([200, 409]);
    const lease = attempts.find(([status]) => status === 200)![1].lease;
    expect((await server.json("GET", url))[1].lease).toBeUndefined();
    const output = "video:" + (await addVideo(server));
    expect((await report(lease, "progress", "Un video verificado", [output], url))[1]).toMatchObject({
      outputs: [output],
      state: "running",
    });
    const [, failed] = await report(lease, "fail", "Falta una toma", [], url);
    expect(failed).toMatchObject({ state: "failed", outputs: [output] });
    expect((await command(Number(failed.revision), "resume", url))[1]).toMatchObject({
      state: "queued",
      outputs: [output],
    });
    const [, next] = await claim(url);
    expect(next.lease).not.toBe(lease);
    expect((await report(lease, "complete", "Atrasado", [], url))[0]).toBe(409);
    expect((await report(next.lease, "complete", "Ya quedó", [output], url))[1]).toMatchObject({
      outputs: [output],
      state: "completed",
      attempt: 2,
    });
    expect((await claim(url))[0]).toBe(409);
  });
  it("holds a question for the person, accepts an answer and cooperatively cancels the next attempt", async () => {
    const url = jobs + "/bb11223344556677";
    await server.json("PUT", url, { json: { ...request, mode: "manual" } });
    expect((await claim(url))[0]).toBe(409);
    const [, taken] = await claim(url, "codex");
    const [, pending] = await report(taken.lease, "question", "¿Qué te dijo?", [], url);
    expect(pending.state).toBe("waiting");
    expect((await command(Number(pending.revision), "reply", url, "Que no entendía."))[1]).toMatchObject({
      state: "queued",
      messages: [{ text: "¿Qué te dijo?" }, { text: "Que no entendía." }],
    });
    const [, next] = await claim(url, "codex");
    expect((await command(next.job.revision, "cancel", url))[1].state).toBe("cancelling");
    expect((await report(next.lease, "progress", "Listo", [], url))[1].state).toBe("cancelling");
    expect((await report(next.lease, "cancelled", "Cancelado", [], url))[1].state).toBe("cancelled");
  });
  it("makes a lost worker recoverable and rejects an expired completion", async () => {
    const url = jobs + "/cc11223344556677";
    await server.json("PUT", "/api/watch", { json: { enabled: true } });
    await server.json("PUT", url, { json: request });
    const [, taken] = await claim(url);
    const key = "production/jobs/cc11223344556677.json";
    const stored = await (await server.bucket.get(key))!.json<Record<string, unknown>>();
    await server.bucket.put(key, JSON.stringify({ ...stored, leaseUntil: "2000-01-01T00:00:00.000Z" }));
    expect((await server.json("GET", url))[1].state).toBe("interrupted");
    expect((await report(taken.lease, "complete", "Tarde", [], url))[0]).toBe(409);
    const [, resumed] = await command(taken.job.revision, "resume", url);
    expect(resumed.state).toBe("queued");
    await command(Number(resumed.revision), "cancel", url);
  });
  it("leaves unfinished uploads out of the results and refuses to complete without a delivery", async () => {
    const url = jobs + "/cc88223344556677";
    await server.json("PUT", url, { json: { ...request, mode: "manual" } });
    const [, taken] = await claim(url, "other");
    const [, partial] = await server.json("POST", "/api/upload/start", {
      json: { title: "Parcial", type: "video/mp4" },
    });
    expect((await report(taken.lease, "complete", "Falta subir", ["video:" + partial.vid], url))[0]).toBe(422);
    expect((await report(taken.lease, "complete", "Sin entrega", [], url))[0]).toBe(422);
    const [, idea] = await server.json("POST", "/api/ideas", {
      json: { title: "Una idea para editar", body: "Una frase" },
    });
    expect((await report(taken.lease, "complete", "Otra cosa", ["idea:" + idea.id], url))[0]).toBe(422);
    expect((await server.json("GET", url))[1]).toMatchObject({ state: "running", outputs: [] });
  });
  it("refreshes consent before starting work and excludes other people and styles", async () => {
    const url = jobs + "/4321abcd12345678";
    const projectId = "project:1234567812345678";
    await server.json("PUT", "/api/production/projects/" + projectId, {
      json: { ...emptyBrief, revision: 0, profile: "ana", style: "claro", title: "Preparación", audience: "Docentes" },
    });
    const preference = "/api/production/preferences/";
    for (const [index, fields] of [
      { profile: "ana", style: "claro", text: "Más pausa" },
      { profile: "juan", style: "claro", text: "Voz rápida" },
      { profile: "ana", style: "otro", text: "Distinto" },
      { profile: "ana", style: "claro", text: "En revisión" },
    ].entries()) {
      await server.json("PUT", preference + "223344556677889" + index, {
        json: { projectId, scope: "style", source: "Comentario", ...fields },
      });
    }
    expect((await server.json("PUT", url, { json: { ...request, projectId } }))[1].context).toMatchObject({
      preferences: ["En revisión", "Más pausa"],
    });
    await server.json("PATCH", preference + "2233445566778893", { json: { active: false, revision: 1 } });
    expect((await command(1, "manual", url))[1]).toMatchObject({ mode: "manual" });
    expect((await claim(url, "codex"))[1].job).toMatchObject({
      context: { brief: { audience: "Docentes" }, preferences: ["Más pausa"] },
    });
  });
  it.each([
    { request: " " },
    { projectId: "../" },
    { kind: "command" },
    { mode: "exec" },
    { resources: ["video:invalid"] },
  ])("rejects requests outside the editorial contract", async (invalid) => {
    expect((await server.json("PUT", jobUrl, { json: { ...request, ...invalid } }))[0]).toBe(400);
  });
});

it("refuses a retained delivery that went to the trash before the job resumed", async () => {
  const url = jobs + "/cc88223344556672";
  const video = await addVideo(server);
  const output = "video:" + video;
  await server.json("PUT", url, { json: { ...request, mode: "manual" } });
  const [, first] = await claim(url, "codex");
  await report(first.lease, "progress", "Primera versión", [output], url);
  const [, failed] = await report(first.lease, "fail", "Falta revisar", [], url);
  expect((await server.json("DELETE", "/api/videos/" + video))[0]).toBe(200);
  expect((await command(failed.revision as number, "resume", url))[0]).toBe(200);
  const [, next] = await claim(url, "codex");
  expect((await report(next.lease, "complete", "Listo", [], url))[0]).toBe(422);
  expect((await report(next.lease, "complete", "Listo", [output], url))[0]).toBe(422);
  expect((await server.json("GET", url))[1]).toMatchObject({ state: "running", outputs: [output] });
  const replacement = "video:" + (await addVideo(server));
  expect((await report(next.lease, "complete", "Reemplazo", [replacement], url))[1]).toMatchObject({
    state: "completed",
    outputs: [replacement],
  });
});

it("keeps an incomplete batch for retry and never treats source clips as new deliveries", async () => {
  const url = jobs + "/ff01234567891111";
  const source = "video:" + (await addVideo(server));
  const one = "video:" + (await addVideo(server)),
    two = "video:" + (await addVideo(server)),
    three = "video:" + (await addVideo(server));
  const sent = {
    ...request,
    request: "Sacame tres videos de este material",
    kind: "variants",
    mode: "manual",
    resources: [source],
  };
  expect((await server.json("PUT", url, { json: sent }))[0]).toBe(200);
  const [, taken] = await claim(url, "codex");
  expect((await report(taken.lease, "complete", "Listo", [source, one, two], url))[0]).toBe(422);
  expect((await report(taken.lease, "complete", "Listo", [one, two], url))[1]).toMatchObject({
    state: "failed",
    outputs: [one, two],
    expected: 3,
  });
  const [, partial] = await server.json("GET", url);
  await command(Number(partial.revision), "resume", url);
  const [, again] = await claim(url, "codex");
  expect((await report(again.lease, "complete", "Listo", [three], url))[1]).toMatchObject({
    state: "completed",
    outputs: [one, two, three],
  });
});

it("blocks a missing source once without starving the next automatic request and resumes after restore", async () => {
  const source = await addVideo(server);
  const path = jobs + "/da11ab1e00000001";
  const next = jobs + "/da11ab1e00000002";
  const bulk = (action: string) => server.json("POST", "/api/videos/bulk", { json: { vids: [source], action } });
  await server.json("PUT", "/api/watch", { json: { enabled: true } });
  const payload = { ...request, resources: ["video:" + source] };
  expect((await server.json("PUT", path, { json: payload }))[0]).toBe(200);
  expect((await server.json("PUT", next, { json: request }))[0]).toBe(200);
  await bulk("delete");
  expect((await claim(path))[0]).toBe(422);
  const [, paused] = await server.json("GET", path);
  expect(paused).toMatchObject({ state: "failed", attempt: 0, message: expect.stringMatching(/material|pieza/i) });
  expect(paused.lease).toBeUndefined();
  expect((await server.json("PUT", path, { json: payload }))[1]).toEqual(paused);
  expect(await (await server.request("GET", "/api/watch/listen?since=1&claude=ready")).text()).toMatch(
    /production:da11ab1e00000002/,
  );
  await bulk("restore");
  expect((await command(Number(paused.revision), "resume", path))[1].state).toBe("queued");
  const [, taken] = await claim(path);
  expect(taken.job).toMatchObject({ attempt: 1, state: "running", resources: ["video:" + source] });
  await report(taken.lease, "fail", "Terminó la prueba", [], path);
  await command(1, "cancel", next);
});
