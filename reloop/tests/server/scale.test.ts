// @vitest-environment node
/** Contenido a escala: the projects (boards), the render queue «Renderizar con Claude», the helper and the styles. */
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

const board = (id: string) => ({
  id,
  nombre: "Tienda",
  fuentes: [
    {
      id: "f1",
      perfume: "Rosa",
      versiones: [{ id: "v1" }],
      partes: [
        { id: "G1", texto: "Gancho", d: 2.4 },
        { id: "C1", texto: "Cierre", d: 3.2 },
        { id: "X1", texto: "Falta", d: 1, falta: true },
      ],
    },
  ],
  videos: [{ code: "VID-1" }],
});

type Job = { id: string; estado: string; piezas: string[]; dur: number; vid?: string };

describe("projects", () => {
  it("creates one with its folder, lists it, changes it and moves it to the trash", async () => {
    const [created, project] = await reloop.json<{ id: string; carpeta: string; crudosCarpeta: string }>(
      "POST",
      "/api/scale",
      {
        json: { nombre: "Mi proyecto", grupo: "clientes" },
      },
    );
    expect(created).toBe(200);
    expect(project.id).toMatch(/^mi-proyecto-[a-f0-9]{4}$/);
    const [, folders] = await reloop.json<{ id: string; name: string; parent?: string }[]>("GET", "/api/folders");
    expect(folders.find((folder) => folder.id === project.crudosCarpeta)).toMatchObject({
      name: "Crudos",
      parent: project.carpeta,
    });

    const [listed, list] = await reloop.json<{ id: string; grupo: string; pedido: string }[]>("GET", "/api/scale");
    expect([listed, list.find((row) => row.id === project.id)]).toMatchObject([
      200,
      { grupo: "clientes", pedido: "esperando" },
    ]);

    const [patched, afterPatch] = await reloop.json<{ tablero: { modo: string } }>(
      "PATCH",
      `/api/scale/${project.id}`,
      {
        json: { modo: "cortes" },
      },
    );
    expect([patched, afterPatch.tablero.modo]).toEqual([200, "cortes"]);

    const [deleted, afterDelete] = await reloop.json<{ ok: boolean; trash: string }>(
      "DELETE",
      `/api/scale/${project.id}`,
    );
    expect([deleted, afterDelete.trash]).toEqual([
      200,
      `trash/${new Date().toISOString().slice(0, 10)}/scale/boards/${project.id}.json`,
    ]);
    expect(await reloop.json("GET", `/api/scale/${project.id}`)).toEqual([404, { error: "no existe" }]);
  });

  it("keeps what the person chose when Claude uploads the whole board", async () => {
    await reloop.json("PUT", "/api/scale/tienda-1", { json: { ...board("tienda-1"), grupo: "tiendas" } });
    expect(
      await reloop.json("PUT", "/api/scale/tienda-1", { json: { nombre: "Tienda 2", fuentes: [], videos: [] } }),
    ).toEqual([200, { ok: true }]);
    const [read, saved] = await reloop.json<{ nombre: string; grupo: string; id: string }>(
      "GET",
      "/api/scale/tienda-1",
    );
    expect([read, saved.nombre, saved.grupo, saved.id]).toEqual([200, "Tienda 2", "tiendas", "tienda-1"]);
  });

  it("refuses a project without a name, a board that is not an object and an extra segment", async () => {
    expect(await reloop.json("POST", "/api/scale", { json: {} })).toEqual([
      400,
      { error: "Poné un nombre para el proyecto" },
    ]);
    expect(await reloop.json("PUT", "/api/scale/tienda-2", { json: [1] })).toEqual([400, { error: "tablero" }]);
    expect(await reloop.json("DELETE", "/api/scale/tienda-1/extra")).toEqual([
      404,
      { error: "Ruta desconocida: /api/scale/tienda-1/extra" },
    ]);
    expect(await reloop.json("PATCH", "/api/scale/no-hay", { json: { oculto: true } })).toEqual([
      404,
      { error: "Ese proyecto no existe" },
    ]);
  });

  it("needs the owner", async () => {
    expect(await online.json("GET", "/api/scale")).toEqual([401, { error: "clave incorrecta" }]);
    expect(await online.json("GET", "/api/scale/tienda-1/render")).toEqual([401, { error: "clave incorrecta" }]);
    expect(await online.json("GET", "/api/styles")).toEqual([401, { error: "clave incorrecta" }]);
  });
});

describe("render queue", () => {
  it("queues a variant, does not repeat it, and Claude takes it, finishes it and deletes it", async () => {
    await reloop.json("PUT", "/api/scale/tienda-3", { json: board("tienda-3") });
    const [queued, first] = await reloop.json<{ trabajo: Job }>("POST", "/api/scale/tienda-3/render", {
      json: { fuente: "f1", piezas: ["G1", "C1"] },
    });
    expect([queued, first.trabajo.estado, first.trabajo.dur, first.trabajo.piezas]).toEqual([
      200,
      "pendiente",
      6,
      ["G1", "C1"],
    ]);
    const [, again] = await reloop.json<{ trabajo: Job }>("POST", "/api/scale/tienda-3/render", {
      json: { fuente: "f1", piezas: ["G1", "C1"] },
    });
    expect(again.trabajo.id).toBe(first.trabajo.id);

    const job = `/api/scale/tienda-3/render/${first.trabajo.id}`;
    const [claimed, afterClaim] = await reloop.json<{ trabajo: Job }>("POST", `${job}/claim`, {
      json: { motor: "claude" },
    });
    expect([claimed, afterClaim.trabajo.estado]).toEqual([200, "renderizando"]);
    expect(await reloop.json("POST", `${job}/claim`, { json: {} })).toEqual([
      409,
      { error: "Ya lo está haciendo Claude" },
    ]);
    expect(await reloop.json("POST", `${job}/done`, { json: { vid: "0123456789" } })).toEqual([
      404,
      { error: "Ese video no está en Reloop" },
    ]);
    const vid = await addVideo(reloop);
    const [done, afterDone] = await reloop.json<{ trabajo: Job }>("POST", `${job}/done`, { json: { vid } });
    expect([done, afterDone.trabajo.estado, afterDone.trabajo.vid]).toEqual([200, "revisar", vid]);
    const [, queue] = await reloop.json<{ trabajos: Job[] }>("GET", "/api/scale/tienda-3/render");
    expect(queue.trabajos.map((each) => each.estado)).toEqual(["revisar"]);
    expect(await reloop.json("POST", `${job}/delete`)).toEqual([200, { trabajo: null }]);
    expect(await reloop.json("POST", `${job}/retry`)).toEqual([404, { error: "Ese video ya no está en la cola" }]);
  });

  it("refuses a piece that is not recorded, a missing board and a sheet without builder", async () => {
    await reloop.json("PUT", "/api/scale/tienda-4", { json: board("tienda-4") });
    expect(await reloop.json("POST", "/api/scale/tienda-4/render", { json: { fuente: "f1", piezas: ["X1"] } })).toEqual(
      [
        400,
        {
          error: "X1 todavía no está grabada: sacala para poder renderizar",
          omitidos: [
            { codigo: null, nombre: "X1", motivo: "X1 todavía no está grabada: sacala para poder renderizar" },
          ],
        },
      ],
    );
    expect(await reloop.json("POST", "/api/scale/no-hay/render", { json: { fuente: "f1", piezas: ["G1"] } })).toEqual([
      404,
      { error: "Ese tablero no existe" },
    ]);
    expect(
      await reloop.json("POST", "/api/scale/tienda-4/render", { json: { fuente: "otra", piezas: ["G1"] } }),
    ).toEqual([400, { error: "Este tablero no tiene armador" }]);
  });

  it("queues a batch and reports what it skipped", async () => {
    await reloop.json("PUT", "/api/scale/tienda-5", { json: board("tienda-5") });
    const [status, body] = await reloop.json<{ creados: number; omitidos: { motivo: string }[] }>(
      "POST",
      "/api/scale/tienda-5/render",
      {
        json: {
          fuente: "f1",
          lote: [
            { codigo: "VID-1", piezas: ["G1"] },
            { codigo: "OTRO", piezas: ["G1"] },
          ],
        },
      },
    );
    expect([status, body.creados, body.omitidos.map((each) => each.motivo)]).toEqual([
      200,
      1,
      ["Ese video no está en el tablero"],
    ]);
  });
});

describe("helper and styles", () => {
  it("knows when the automatic render is on", async () => {
    expect(await reloop.json("GET", "/api/scale-helper")).toEqual([200, { alive: false }]);
    expect(await reloop.json("POST", "/api/scale-helper", { json: {} })).toEqual([200, { ok: true }]);
    expect(await reloop.json("GET", "/api/scale-helper")).toEqual([200, { alive: true }]);
    expect(await reloop.json("POST", "/api/scale-helper", { json: { alive: false } })).toEqual([200, { ok: true }]);
    expect(await reloop.json("GET", "/api/scale-helper")).toEqual([200, { alive: false }]);
  });

  it("lists the video skills as styles, with short names", async () => {
    const [status, body] = await reloop.json<{ styles: { v: string; n: string }[] }>("GET", "/api/styles");
    expect(status).toBe(200);
    expect(body.styles.find((style) => style.v === "reel")).toEqual({ v: "reel", n: "Reel" });
    expect(body.styles.some((style) => ["escala", "otro"].includes(style.v))).toBe(false);
  });
});
