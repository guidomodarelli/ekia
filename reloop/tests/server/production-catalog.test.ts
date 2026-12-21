// @vitest-environment node
/** Contract for the summaries used by Today, Projects and Learnings. */
import { beforeAll, afterAll, it, expect } from "vitest";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});
const catalog = async () => server.json<{ assets: { key: string; title: string }[] }>("GET", "/api/production/catalog");
const asset = async (key: string) => (await catalog())[1].assets.find((item) => item.key === key);
it("links a script to the actual idea and refreshes a title without sending the dialogue", async () => {
  const [, idea] = await server.json("POST", "/api/ideas", {
    json: { title: "La noticia", body: "Detalle de contexto" },
  });
  const scriptId = "20261220-190000";
  const script = {
    titulo: "Un tema",
    ganchos: [{ dice: "Una frase" }],
    partes: [{ texto: "El diálogo de la pieza" }],
    cierre: "Escribime",
    segundos: 20,
    idea_id: idea.id,
  };
  const path = "/api/preproduction/scripts/" + scriptId;
  expect((await server.json("PUT", path, { json: script }))[0]).toBe(200);
  const [status, first] = await catalog();
  expect(status).toBe(200);
  expect(first.assets).toContainEqual(
    expect.objectContaining({
      key: "script:" + scriptId,
      title: "Un tema",
      parents: ["idea:" + idea.id],
      stage: "record",
    }),
  );
  expect(JSON.stringify(first)).not.toContain("El diálogo de la pieza");
  expect((await server.json("PUT", path, { json: { ...script, titulo: "Un cambio" } }))[0]).toBe(200);
  expect(await asset("script:" + scriptId)).toMatchObject({ title: "Un cambio" });
});
it("keeps approval separate from a reversible manual publication and ignores discarded and hidden assets", async () => {
  const vid = await addVideo(server, { status: "approved" });
  const key = "video:" + vid;
  const url = "/api/production/publications/" + key;
  expect(await asset(key)).toMatchObject({ stage: "approved" });
  const published = { published: true, revision: 0 };
  expect((await server.json("PUT", url, { json: published }))[1]).toMatchObject({ published: true, revision: 1 });
  expect(await asset(key)).toMatchObject({ stage: "published", publication: { revision: 1, published: true } });
  expect((await server.json("PUT", url, { json: { published: false, revision: 0 } }))[0]).toBe(409);
  expect((await server.json("PUT", url, { json: { published: false, revision: 1 } }))[0]).toBe(200);
  expect(await asset(key)).toMatchObject({ stage: "approved", publication: { revision: 2, published: false } });
  const hidden = await addVideo(server);
  await server.bucket.put("v/" + hidden, "hidden", { customMetadata: { hidden: "1" } });
  const deleted = await addVideo(server, { trashedAt: "2026-12-20T01:01:01Z" });
  expect(await asset("video:" + hidden)).toBeUndefined();
  expect(await asset("video:" + deleted)).toBeUndefined();
  expect((await server.json("PUT", "/api/production/publications/idea:0123456789ab", { json: published }))[0]).toBe(
    400,
  );
});
it("reports only unresolved feedback, reviewable pauses and the latest observations, keeping zero inquiries", async () => {
  const vid = await addVideo(server, {
    comments: [
      { id: "one", t: 3, text: "Revisá el cierre", resolved: false },
      { id: "two", t: 4, text: "Ya está", resolved: true },
    ],
  });
  const key = "video:" + vid;
  const measurement = {
    campaign: "Invierno",
    audience: "Nuevos",
    from: "2026-11-01",
    to: "2026-11-07",
    inquiries: 0,
    retentionBySecond: [100, 72],
  };
  const url = "/api/outcomes/" + vid;
  expect(
    (await server.json("PUT", url, { json: { revision: 0, values: { ...measurement, inquiries: 0.5 } } }))[0],
  ).toBe(400);
  expect((await server.json("PUT", url, { json: { revision: 0, values: measurement } }))[0]).toBe(200);
  const raw = "original.mov";
  const source = {
    raw,
    marksFile: "confidencial",
    marks: [],
    pauses: [
      { id: "p1", confidence: "low", reelAt: 2.4 },
      { id: "p2", confidence: "high", reelAt: 5 },
    ],
  };
  await server.bucket.put("pauses/" + vid + ".json", JSON.stringify({ person: "ana", sources: [source] }));
  const item = await asset(key);
  expect(item).toMatchObject({ comments: 1, pauses: 1, result: { revision: 1, values: { inquiries: 0 } } });
  expect(JSON.stringify(item)).not.toMatch(/confidencial|retentionBySecond|Ya está/);
  await server.bucket.put(
    "pauses/" + vid + ".json",
    JSON.stringify({ person: "ana", sources: [{ ...source, marks: [{ id: "p1", author: "ana", decision: "ok" }] }] }),
  );
  expect((await server.json("PUT", url, { json: { revision: 1, values: { ...measurement, inquiries: 5 } } }))[0]).toBe(
    200,
  );
  expect(await asset(key)).toMatchObject({ pauses: 0, result: { revision: 2, values: { inquiries: 5 } } });
});

it("keeps older videos without metadata in the catalog and refreshes the title as metadata arrives", async () => {
  const id = "aecc123412";
  const key = "video:" + id;
  const file = "v/" + id;
  await server.bucket.put(file, "clip", { customMetadata: { title: "Primera toma" } });
  await server.bucket.put("v/aecc123413", "image", { httpMetadata: { contentType: "image/png" } });
  await server.bucket.put("v/aecc123414", "slide", { customMetadata: { hidden: "1" } });
  const [, first] = await catalog();
  expect(first.assets.find((item) => item.key === key)).toMatchObject({ title: "Primera toma", stage: "edit" });
  expect(first.assets.some((item) => ["video:aecc123413", "video:aecc123414"].includes(item.key))).toBe(false);
  await server.bucket.put(file, "clip", { customMetadata: { title: "Segunda toma" } });
  expect(await asset(key)).toMatchObject({ title: "Segunda toma" });
  await server.bucket.put("m/" + id + ".json", JSON.stringify({ vid: id, title: "Edición", status: "approved" }));
  expect(await asset(key)).toMatchObject({ title: "Edición", stage: "approved" });
  await server.bucket.delete(file);
  expect(await asset(key)).toBeUndefined();
});

it("keeps supporting shots separate from speech in the catalog and the request", async () => {
  const scriptId = "20261221-102030";
  const path = "/api/preproduction/scripts/" + scriptId;
  const support = await addVideo(server);
  const take = await addVideo(server);
  const script = {
    titulo: "La muestra",
    ganchos: [{ dice: "La apertura" }],
    partes: [
      {
        texto: "Mirá acá",
        pantalla: "Búsqueda por fecha",
        formato: "iphone",
        tomas: [{ plano: "pantalla", accion: "Tocá la lupa" }],
      },
    ],
    cierre: "Listo",
  };
  expect((await server.json("PUT", path, { json: script }))[0]).toBe(200);
  const recording = "/api/recording/" + scriptId;
  const [, initial] = await server.json("GET", recording);
  const [status, withSupport] = await server.json("POST", recording, {
    json: { version: initial.version, action: "support-video", supportId: "body-1", videoId: support },
  });
  expect(status).toBe(200);
  expect(
    (
      await server.json("POST", recording, {
        json: { version: withSupport.version, action: "video", videoId: take, linked: true },
      })
    )[0],
  ).toBe(200);
  const key = "script:" + scriptId;
  expect(await asset(key)).toMatchObject({ takes: ["video:" + take], supports: ["video:" + support] });
  const url = "/api/production/jobs/abcdf12412345aac";
  const job = {
    projectId: key,
    resources: [key, "video:" + take, "video:" + support],
    request: "Editá el video",
    kind: "edit",
    mode: "manual",
  };
  expect((await server.json("PUT", url, { json: job }))[0]).toBe(200);
  const [, claimed] = await server.json("POST", url + "/claim", { json: { agent: "codex" } });
  expect(claimed).toMatchObject({
    job: {
      context: { recordings: [{ script: key, takes: ["video:" + take], supports: { "body-1": "video:" + support } }] },
    },
  });
});
