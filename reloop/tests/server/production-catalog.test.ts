// @vitest-environment node
/** Contract for the summaries used by Today, Projects and Learnings. */
import { beforeAll, afterAll, it, expect } from "vitest";
import type { Job } from "../../web/src/comun/production/jobs.ts";
import { PRE_SCRIPTS, type Script } from "../../web/src/server/storage/preproduction.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

const scriptError =
  "ERROR: El resumen del guion no coincide con su idea o su última edición. POR QUÉ: La lista debe mostrar el título vigente sin exponer el diálogo. CÓMO: Revisá la lectura de guiones en production/asset-readers.ts y la caché de catalog.ts.";
const publicationError =
  "ERROR: La publicación no respetó el estado o la revisión de la pieza. POR QUÉ: Aprobar, publicar y deshacer son decisiones distintas. CÓMO: Revisá las revisiones de production/publications.ts.";
const visibilityError =
  "ERROR: Se listó un video oculto o descartado. POR QUÉ: La biblioteca solo debe ofrecer material disponible. CÓMO: Revisá los filtros en production/catalog.ts y asset-readers.ts.";
const outcomeError =
  "ERROR: El catálogo mezcló mediciones y pendientes o perdió un cero. POR QUÉ: La comparación depende de resultados vigentes y de la privacidad de las notas. CÓMO: Revisá las observaciones y pausas en production/asset-readers.ts.";
const legacyError =
  "ERROR: El catálogo antiguo no siguió los cambios de la biblioteca. POR QUÉ: También los videos sin ficha deben mostrar el título y estado actuales. CÓMO: Revisá la versión y los metadatos de v/ en production/catalog.ts.";
const supportError =
  "ERROR: Las tomas y los apoyos no se entregaron por separado. POR QUÉ: Un plano de apoyo no debe sustituir la voz de la grabación. CÓMO: Revisá el vínculo con la sesión en production/resources.ts.";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(async () => {
  await server.stop();
});
const catalog = async () => server.json<{ assets: { key: string; title: string }[] }>("GET", "/api/production/catalog");
const asset = async (key: string) => (await catalog())[1].assets.find((item) => item.key === key);
it("muestra la revisión del guion en vez de proponer grabarlo", async () => {
  const id = "20261223-180019";
  const value = {
    titulo: "Una apertura",
    ganchos: [{ dice: "¿Lo ves?" }],
    partes: [{ texto: "Mirá." }],
    estado: "en revisión",
  };
  const path = "/api/preproduction/scripts/" + id;
  const [status] = await server.json("PUT", path, { json: value });
  expect(status, `${scriptError}`).toBe(200);
  expect(await asset("script:" + id), `${scriptError}`).toMatchObject({ stage: "review" });
  await server.json("POST", path, { json: { estado: "por grabar" } });
  expect(await asset("script:" + id), `${scriptError}`).toMatchObject({ stage: "record" });
});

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
  expect((await server.json("PUT", path, { json: script }))[0], `${scriptError}`).toBe(200);
  const [status, first] = await catalog();
  expect(status, `${scriptError}`).toBe(200);
  expect(first.assets, `${scriptError}`).toContainEqual(
    expect.objectContaining({
      key: "script:" + scriptId,
      title: "Un tema",
      parents: ["idea:" + idea.id],
      stage: "review",
    }),
  );
  expect(JSON.stringify(first), `${scriptError}`).not.toContain("El diálogo de la pieza");
  expect((await server.json("PUT", path, { json: { ...script, titulo: "Un cambio" } }))[0], `${scriptError}`).toBe(200);
  expect(await asset("script:" + scriptId), `${scriptError}`).toMatchObject({ title: "Un cambio", stage: "review" });
});
it("keeps approval separate from a reversible manual publication and ignores discarded and hidden assets", async () => {
  const vid = await addVideo(server, { status: "approved" });
  const key = "video:" + vid;
  const url = "/api/production/publications/" + key;
  expect(await asset(key), `${publicationError}`).toMatchObject({ stage: "approved" });
  const published = { published: true, revision: 0 };
  expect((await server.json("PUT", url, { json: published }))[1], `${publicationError}`).toMatchObject({
    published: true,
    revision: 1,
  });
  expect(await asset(key), `${publicationError}`).toMatchObject({
    stage: "published",
    publication: { revision: 1, published: true },
  });
  expect((await server.json("PUT", url, { json: { published: false, revision: 0 } }))[0], `${publicationError}`).toBe(
    409,
  );
  expect((await server.json("PUT", url, { json: { published: false, revision: 1 } }))[0], `${publicationError}`).toBe(
    200,
  );
  expect(await asset(key), `${publicationError}`).toMatchObject({
    stage: "approved",
    publication: { revision: 2, published: false },
  });
  const hidden = await addVideo(server);
  await server.bucket.put("v/" + hidden, "hidden", { customMetadata: { hidden: "1" } });
  const deleted = await addVideo(server, { trashedAt: "2026-12-20T01:01:01Z" });
  expect(await asset("video:" + hidden), `${visibilityError}`).toBeUndefined();
  expect(await asset("video:" + deleted), `${visibilityError}`).toBeUndefined();
  expect(
    (await server.json("PUT", "/api/production/publications/idea:0123456789ab", { json: published }))[0],
    `${publicationError}`,
  ).toBe(400);
});
it("counts a video with results as published, unless the person says it is not", async () => {
  const vid = await addVideo(server);
  const key = "video:" + vid;
  const resultsError =
    "ERROR: Un video con números de la red sigue como si no se hubiera publicado. POR QUÉ: la persona ya los cargó y Hoy le pide editarlo. CÓMO: revisá el estado del video en production/asset-readers.ts.";
  await server.json("PUT", "/api/outcomes/" + vid, { json: { revision: 0, values: { views: 1200 } } });
  expect(await asset(key), `${resultsError}`).toMatchObject({
    stage: "published",
    publication: { published: true, revision: 0 },
  });
  const undone = await server.json("PUT", "/api/production/publications/" + key, {
    json: { published: false, revision: 0 },
  });
  expect(undone[0], `${publicationError}`).toBe(200);
  expect(await asset(key), `${publicationError}`).toMatchObject({ stage: "edit", publication: { published: false } });

  await server.json("PUT", "/api/outcomes/" + vid, { json: { revision: 1, values: { views: 1500 } } });
  expect(await asset(key), `${resultsError}`).toMatchObject({
    stage: "published",
    publication: { published: true, revision: 1 },
  });
});
it("shows a video measured before the upgrade as published, although its summary was already saved", async () => {
  const vid = await addVideo(server);
  const key = "video:" + vid;
  await server.json("PUT", "/api/outcomes/" + vid, { json: { revision: 0, values: { views: 1200 } } });
  const metadata = await server.bucket.get("m/" + vid + ".json");
  const results = await server.bucket.get("outcomes/" + vid + ".json");
  // The index before the upgrade: every source is current, but the summary was made by the old rules.
  const legacy = {
    [key]: {
      stamp: [metadata!.etag, "", "", results!.etag].join("|"),
      asset: { key, kind: "video", title: "Clip", parents: [], stage: "edit", updatedAt: "2026-12-10T00:00:00.000Z" },
    },
  };
  await server.bucket.put("index/production-v1.json", JSON.stringify(legacy));
  expect(
    await asset(key),
    "ERROR: Un video ya medido sigue sin figurar publicado. POR QUÉ: El resumen guardado antes del cambio tapa la regla nueva. CÓMO: subí la versión de `video` en PROJECTIONS, en production/catalog.ts.",
  ).toMatchObject({ stage: "published", publication: { published: true } });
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
    inquiries: 0,
    campaign: "Invierno",
    retentionBySecond: [100, 72],
  };
  const url = "/api/outcomes/" + vid;
  expect(
    (await server.json("PUT", url, { json: { revision: 0, values: { ...measurement, inquiries: 0.5 } } }))[0],
    `${outcomeError}`,
  ).toBe(400);
  expect((await server.json("PUT", url, { json: { revision: 0, values: measurement } }))[0], `${outcomeError}`).toBe(
    200,
  );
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
  expect(item, `${outcomeError}`).toMatchObject({
    comments: 1,
    pauses: 1,
    result: { revision: 1, values: { inquiries: 0 } },
  });
  expect(JSON.stringify(item), `${outcomeError}`).not.toMatch(/confidencial|retentionBySecond|Ya está/);
  await server.bucket.put(
    "pauses/" + vid + ".json",
    JSON.stringify({ person: "ana", sources: [{ ...source, marks: [{ id: "p1", author: "ana", decision: "ok" }] }] }),
  );
  expect(
    (await server.json("PUT", url, { json: { revision: 1, values: { ...measurement, inquiries: 5 } } }))[0],
    `${outcomeError}`,
  ).toBe(200);
  expect(await asset(key), `${outcomeError}`).toMatchObject({
    pauses: 0,
    result: { revision: 2, values: { inquiries: 5 } },
  });
});

it("keeps older videos without metadata in the catalog and refreshes the title as metadata arrives", async () => {
  const id = "aecc123412";
  const key = "video:" + id;
  const file = "v/" + id;
  await server.bucket.put(file, "clip", { customMetadata: { title: "Primera toma" } });
  await server.bucket.put("v/aecc123413", "image", { httpMetadata: { contentType: "image/png" } });
  await server.bucket.put("v/aecc123414", "slide", { customMetadata: { hidden: "1" } });
  const [, first] = await catalog();
  expect(
    first.assets.find((item) => item.key === key),
    `${legacyError}`,
  ).toMatchObject({ title: "Primera toma", stage: "edit" });
  expect(
    first.assets.some((item) => ["video:aecc123413", "video:aecc123414"].includes(item.key)),
    `${legacyError}`,
  ).toBe(false);
  await server.bucket.put(file, "clip", { customMetadata: { title: "Segunda toma" } });
  expect(await asset(key), `${legacyError}`).toMatchObject({ title: "Segunda toma" });
  await server.bucket.put("m/" + id + ".json", JSON.stringify({ vid: id, title: "Edición", status: "approved" }));
  expect(await asset(key), `${legacyError}`).toMatchObject({ title: "Edición", stage: "approved" });
  await server.bucket.delete(file);
  expect(await asset(key), `${legacyError}`).toBeUndefined();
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
  expect((await server.json("PUT", path, { json: script }))[0], `${supportError}`).toBe(200);
  const recording = "/api/recording/" + scriptId;
  const [, initial] = await server.json("GET", recording);
  const [status, withSupport] = await server.json("POST", recording, {
    json: { version: initial.version, action: "support-video", supportId: "body-1", videoId: support },
  });
  expect(status, `${supportError}`).toBe(200);
  expect(
    (
      await server.json("POST", recording, {
        json: { version: withSupport.version, action: "video", videoId: take, linked: true },
      })
    )[0],
    `${supportError}`,
  ).toBe(200);
  const key = "script:" + scriptId;
  // A selected video can still be linked to a cue that is absent from the current text.
  const scriptKey = PRE_SCRIPTS + scriptId + ".json";
  const stored = await (await server.bucket.get(scriptKey))!.json<Script>();
  stored.recording!.supportVideos!["body-2"] = take;
  stored.recording!.readySupports.push("body-2");
  await server.bucket.put(scriptKey, JSON.stringify(stored));
  const source = await server.bucket.get(scriptKey);
  const cached = {
    [key]: {
      stamp: ["script-v2", source!.etag, ""].join("|"),
      asset: {
        key,
        kind: "script",
        title: script.titulo,
        parents: [],
        stage: "record",
        updatedAt: "2026-12-10T00:00:00.000Z",
        takes: ["video:" + take],
        supports: ["video:" + support, "video:" + take],
        recording: { pendingSupports: -1 },
      },
    },
  };
  await server.bucket.put("index/production-v1.json", JSON.stringify(cached));
  expect(
    await asset(key),
    "ERROR: Hay apoyos ajenos al guion. POR QUÉ: El catálogo debe contar solo las indicaciones vigentes. CÓMO: revisá el resumen de grabación y su versión en catalog.ts.",
  ).toMatchObject({ takes: ["video:" + take], supports: ["video:" + support], recording: { pendingSupports: 0 } });
  const url = "/api/production/jobs/abcdf12412345aac";
  const job = {
    projectId: key,
    resources: [key, "video:" + take, "video:" + support],
    request: "Editá el video",
    kind: "edit",
    mode: "manual",
  };
  expect((await server.json("PUT", url, { json: job }))[0], `${supportError}`).toBe(200);
  const [claimStatus, claimed] = await server.json<{ job: Job }>("POST", url + "/claim", {
    json: { agent: "codex", mode: "manual" },
  });
  expect(claimStatus, `${supportError}`).toBe(200);
  expect(claimed.job.context.recordings, `${supportError}`).toStrictEqual([
    { script: key, takes: ["video:" + take], supports: { "body-1": "video:" + support } },
  ]);
});
