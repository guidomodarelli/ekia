// @vitest-environment node
/**
 * «Claude atento»: the switch, what the listener (`watcher.py`) reads in plain text, the progress it reports, «Mostrar en
 * Finder», and the 409 that keeps a video's status while Claude has it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;

beforeAll(async () => {
  reloop = await startTestServer({ LOCAL_MODE: "1", OWNER_NAME: "Guido" });
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Status = {
  enabled: boolean;
  listening: boolean;
  working: boolean;
  starting: boolean;
  videos: Record<string, { state: string; title: string }>;
};

async function listen(since = 0): Promise<string> {
  const answer = await reloop.request("GET", `/api/watch/listen?since=${since}&claude=ready`);
  expect(answer.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  return answer.text();
}

describe("switch and listener", () => {
  it("guarda el motor sin encender Faro y espera a Codex sin dar el pedido a Claude", async () => {
    const issue =
      "ERROR: El trabajo se entregó con otra cuenta. POR QUÉ: Elegir un motor no autoriza al otro. CÓMO: Revisá PUT /api/watch y el estado del motor en listen.";
    const local = await startTestServer({ LOCAL_MODE: "1" });
    try {
      for (const json of [{ provider: "otro" }, { provider: "codex", enabled: true }]) {
        expect((await local.json("PUT", "/api/watch", { json }))[0], `${issue}`).toBe(400);
      }
      expect(await local.json("PUT", "/api/watch", { json: { provider: "codex" } }), `${issue}`).toMatchObject([
        200,
        { enabled: false, provider: "codex" },
      ]);
      expect((await local.json("GET", "/api/watch"))[1], `${issue}`).toMatchObject({
        provider: "codex",
        enabled: false,
      });
      await local.json("PUT", "/api/watch", { json: { enabled: true } });
      const vid = await addVideo(local);
      await local.json("POST", "/api/watch/request", { json: { vid } });
      const poll = async (extra: string) =>
        (await local.request("GET", "/api/watch/listen?since=0&claude=ready" + extra)).text();
      for (const extra of ["", "&codex=needs_authorization", "&codex=desconocido"]) {
        expect(await poll(extra), `${issue}`).toMatch(/^wait /);
      }
      expect((await local.json("GET", "/api/watch"))[1], `${issue}`).toMatchObject({
        provider: "codex",
        codex: "needs_authorization",
        videos: { [vid]: { state: "requested" } },
      });
      // Un pedido pendiente sobrevive incluso si ya hay más avisos que el límite del historial.
      for (let index = 0; index < 41; index++) {
        const [status] = await local.json("POST", "/api/ideas", { json: { raw: "Prueba de idea " + index } });
        expect(status, `${issue}`).toBe(200);
      }
      expect(await poll("&codex=ready"), `${issue}`).toMatch(/^changes \d+ provider:codex\n- Hacer de nuevo:/);
      expect((await local.json("GET", "/api/watch"))[1], `${issue}`).toMatchObject({
        provider: "codex",
        codex: "ready",
        videos: { [vid]: { state: "working" } },
      });
      const [changed, status] = await local.json("PUT", "/api/watch", { json: { provider: "claude" } });
      expect([changed, status], `${issue}`).toMatchObject([
        200,
        { provider: "claude", workingProvider: "codex", working: true },
      ]);
    } finally {
      await local.stop();
    }
  });

  it("sleeps while the switch is off, and asks for a request with it off", async () => {
    expect((await listen()).startsWith("sleep 30\n")).toBe(true);
    const vid = await addVideo(reloop);
    expect(await reloop.json("POST", "/api/watch/request", { json: { vid } })).toEqual([
      409,
      { error: "Faro está apagado: prendelo y probá de nuevo" },
    ]);
  });

  it("refuses a switch without enabled, and a request without a video", async () => {
    expect(await reloop.json("PUT", "/api/watch", { json: { enabled: "sí" } })).toEqual([
      400,
      { error: "Falta enabled (true o false)" },
    ]);
    expect(await reloop.json("POST", "/api/watch/request", { json: {} })).toEqual([
      400,
      { error: "Falta el video (vid)" },
    ]);
    expect(await reloop.json("GET", "/api/watch/nada")).toEqual([404, { error: "no existe" }]);
  });

  it("hands «Hacer de nuevo» to the listener and follows the video until it is done", async () => {
    const vid = await addVideo(reloop, { title: "Mi reel", skill: "reel" });
    const [turnedOn, on] = await reloop.json<Status>("PUT", "/api/watch", { json: { enabled: true } });
    expect([turnedOn, on.enabled]).toEqual([200, true]);
    expect((await listen()).startsWith("wait 5")).toBe(true);

    const [requested, afterRequest] = await reloop.json<Status>("POST", "/api/watch/request", { json: { vid } });
    expect([requested, afterRequest.videos[vid]]).toMatchObject([200, { state: "requested", title: "Mi reel" }]);
    const [, meta] = await reloop.json<{ status: string }>("GET", `/api/meta/${vid}`);
    expect(meta.status).toBe("redo");
    expect(await reloop.json("POST", "/api/watch/request", { json: { vid } })).toEqual([
      409,
      { error: "Faro ya está con este video: esperá a que termine" },
    ]);

    const changes = await listen();
    expect(changes).toMatch(/^changes \d+\n- Hacer de nuevo: "Mi reel" \(video [a-f0-9]{10}\) · skill reel\./);
    const [, working] = await reloop.json<Status>("GET", "/api/watch");
    expect([working.working, working.videos[vid]!.state]).toEqual([true, "working"]);

    const progress = await reloop.request("POST", "/api/watch/progress", {
      json: { task: "Corrigiendo", videos: [vid], finishedAt: Date.now(), ok: true },
    });
    expect([progress.status, await progress.text()]).toEqual([200, "ok\n"]);
    const [, finished] = await reloop.json<Status>("GET", "/api/watch");
    expect(finished.videos[vid]!.state).toBe("done");
  });

  it("divide la cola en lotes que puede cerrar sin dejar videos en curso", async () => {
    const issue =
      "ERROR: Quedaron videos ocupados. POR QUÉ: Faro solo registra el cierre de un lote por vez. CÓMO: Limitá los cambios antes de avanzar el cursor.";
    const local = await startTestServer({ LOCAL_MODE: "1" });
    try {
      await local.json("PUT", "/api/watch", { json: { provider: "codex" } });
      await local.json("PUT", "/api/watch", { json: { enabled: true } });
      const vids: string[] = [];
      for (let index = 0; index < 41; index++) vids.push(await addVideo(local));
      // Dos selecciones distintas por debajo del tope de avisos de la biblioteca.
      for (const group of [vids.slice(0, 21), vids.slice(21)]) {
        const [status] = await local.json("POST", "/api/videos/bulk", {
          json: { vids: group, action: "status", value: "redo" },
        });
        expect(status, `${issue}`).toBe(200);
      }
      let since = 0;
      const taken: string[] = [];
      for (const expected of [30, 11]) {
        const response = await local.request("GET", `/api/watch/listen?since=${since}&codex=ready`);
        const change = await response.text();
        const videos = Array.from(change.matchAll(/\(video ([a-f0-9]{10})\)/g), (match) => match[1]!);
        expect(videos, `${issue}`).toHaveLength(expected);
        taken.push(...videos);
        since = Number(change.split(" ")[1]);
        const report = await local.request("POST", "/api/watch/progress", {
          json: { task: "Revisar", videos, finishedAt: Date.now(), ok: true },
        });
        expect(report.status, `${issue}`).toBe(200);
      }
      expect(new Set(taken), `${issue}`).toEqual(new Set(vids));
      const [, finished] = await local.json<Status>("GET", "/api/watch");
      expect(
        vids.every((vid) => finished.videos[vid]?.state === "done"),
        `${issue}`,
      ).toBe(true);
    } finally {
      await local.stop();
    }
  });

  it("keeps a video's status while Claude has it, by every path", async () => {
    const vid = await addVideo(reloop, { title: "Ocupado" });
    await reloop.json("PUT", "/api/watch", { json: { enabled: true } });
    await reloop.json("POST", "/api/watch/request", { json: { vid } });
    const locked = "Faro está corrigiendo este video: esperá a que termine para cambiarle el estado.";
    expect(await reloop.json("PATCH", `/api/meta/${vid}`, { json: { status: "approved" } })).toEqual([
      409,
      { error: locked, busy: [vid] },
    ]);
    expect(
      await reloop.json("POST", "/api/videos/bulk", { json: { vids: [vid], action: "status", value: "approved" } }),
    ).toEqual([409, { error: locked, busy: [vid] }]);
    const free = await addVideo(reloop);
    expect(
      await reloop.json("POST", "/api/videos/bulk", {
        json: { vids: [vid, free], action: "status", value: "approved" },
      }),
    ).toEqual([
      409,
      {
        error: "Faro está corrigiendo «Ocupado»: esperá a que termine para cambiarles el estado. No cambié ninguno.",
        busy: [vid],
      },
    ]);
    const [, off] = await reloop.json<Status>("PUT", "/api/watch", { json: { enabled: false } });
    expect(off.videos[vid]).toBeUndefined();
  });

  it("says it is starting right after reloop.py launches the listener", async () => {
    const fresh = await startTestServer();
    try {
      const [status, body] = await fresh.json<Status>("POST", "/api/watch/starting");
      expect([status, body.starting, body.listening]).toEqual([200, true, false]);
    } finally {
      await fresh.stop();
    }
  });

  it("needs the owner", async () => {
    expect(await online.json("GET", "/api/watch")).toEqual([401, { error: "clave incorrecta" }]);
  });
});

describe("Mostrar en Finder", () => {
  it("queues the request for the background program and records where the file was", async () => {
    const vid = await addVideo(reloop, { title: "Para mostrar" });
    await reloop.json("PUT", "/api/watch", { json: { enabled: true } });
    const [asked, request] = await reloop.json<{ id: string }>("POST", "/api/watch/reveal", { json: { vid } });
    expect([asked, request.id]).toEqual([200, expect.stringMatching(/^r[a-f0-9]{10}$/)]);
    expect(await reloop.json("GET", `/api/watch/reveal?id=${request.id}`)).toEqual([200, { state: "waiting" }]);
    const queue = await (await reloop.request("GET", "/api/watch/reveal?queue=1")).text();
    expect(queue).toBe(`reveal ${request.id} 18\nPara mostrar\n\n`);
    const revealed = await reloop.request("POST", "/api/watch/revealed", { body: `${request.id}\nC:/videos/a.mp4` });
    expect(await revealed.text()).toBe("ok\n");
    expect(await reloop.json("GET", `/api/watch/reveal?id=${request.id}`)).toEqual([
      200,
      { state: "opened", path: "C:/videos/a.mp4" },
    ]);
  });

  it("refuses a missing video and a bad id", async () => {
    expect(await reloop.json("POST", "/api/watch/reveal", { json: { vid: "0123456789" } })).toEqual([
      404,
      { error: "Ese video ya no está en Reloop" },
    ]);
    expect(await reloop.json("POST", "/api/watch/revealed", { body: "nope\n" })).toEqual([400, { error: "id" }]);
  });
});
