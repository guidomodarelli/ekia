// @vitest-environment node
/** Variantes de video: the projects (boards), the render queue «Generar con Claude», the helper and the styles. */
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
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

const refusal = (field: string, length: number, max: number) => [
  400,
  { error: `${field} tiene ${length} caracteres y se admiten hasta ${max}: acortá el texto` },
];

const foldersNow = async () => (await reloop.json("GET", "/api/folders"))[1];

describe("a text over its limit", () => {
  it("refuses a project before creating its folder", async () => {
    const before = await foldersNow();
    const cases: [object, unknown[]][] = [
      [{ nombre: "n".repeat(81) }, refusal("El nombre del proyecto", 81, 80)],
      [{ nombre: "Largo", ruta: `/${"r".repeat(300)}` }, refusal("La ubicación de la grabación", 301, 300)],
      [
        { nombre: "Largo", guion: { titulo: "Mate", lineas: ["Corta", "l".repeat(401)] } },
        refusal("La línea 2 del guion", 401, 400),
      ],
      [
        { nombre: "Largo", guion: { titulo: "Mate", lineas: [], ganchos: ["g".repeat(401)] } },
        refusal("El gancho 1 del guion", 401, 400),
      ],
    ];
    for (const [json, expected] of cases) expect(await reloop.json("POST", "/api/scale", { json })).toEqual(expected);
    expect(await foldersNow(), "ERROR: un proyecto rechazado dejó carpetas creadas").toEqual(before);
  });

  it("refuses a project's change and leaves it as it was", async () => {
    await reloop.json("PUT", "/api/scale/tienda-8", { json: board("tienda-8") });
    expect(await reloop.json("PATCH", "/api/scale/tienda-8", { json: { nombre: "n".repeat(81) } })).toEqual(
      refusal("El nombre del proyecto", 81, 80),
    );
    expect(await reloop.json("GET", "/api/scale/tienda-8")).toMatchObject([200, { nombre: "Tienda" }]);
  });

  it("refuses a variant's name, note and new scene, and a chat's name, and queues or claims nothing", async () => {
    await reloop.json("PUT", "/api/scale/tienda-9", { json: board("tienda-9") });
    const render = (json: object) =>
      reloop.json("POST", "/api/scale/tienda-9/render", { json: { fuente: "f1", ...json } });
    expect(await render({ piezas: ["G1"], nombre: "v".repeat(121) })).toEqual(
      refusal("El nombre de la variante", 121, 120),
    );
    expect(await render({ piezas: ["G1", "C1"], pasos: [{ id: "G1" }, { id: "C1", nota: "n".repeat(401) }] })).toEqual(
      refusal("La parte 2: la nota", 401, 400),
    );
    expect(await render({ piezas: ["NUEVA"], pasos: [{ nuevo: true, d: 3, texto: "t".repeat(401) }] })).toEqual(
      refusal("La parte 1: lo que pasa en la escena nueva", 401, 400),
    );
    expect(await reloop.json("GET", "/api/scale/tienda-9/render")).toMatchObject([200, { trabajos: [] }]);

    const [, queued] = (await render({ piezas: ["G1", "C1"] })) as [number, { trabajo: Job }];
    const claim = (chat: object) =>
      reloop.json("POST", `/api/scale/tienda-9/render/${queued.trabajo.id}/claim`, { json: { motor: "Claude", chat } });
    expect(await claim({ nombre: "c".repeat(81) })).toEqual(refusal("El nombre del chat", 81, 80));
    expect(await claim({ link: `https://claude.ai/${"c".repeat(300)}` })).toEqual(
      refusal("El link del chat", 318, 300),
    );
    expect(await reloop.json("GET", "/api/scale/tienda-9/render")).toMatchObject([
      200,
      { trabajos: [{ estado: "pendiente" }] },
    ]);
  });

  it("cuts only the name of the folder it makes for a project, with its number when it is taken", async () => {
    const nombre = "p".repeat(70);
    const folderOf = async () => {
      const [, project] = await reloop.json<{ carpeta: string }>("POST", "/api/scale", { json: { nombre } });
      const [, folders] = await reloop.json<{ id: string; name: string }[]>("GET", "/api/folders");
      return folders.find((folder) => folder.id === project.carpeta)?.name;
    };
    expect([await folderOf(), await folderOf()]).toEqual(["p".repeat(60), `${"p".repeat(58)} 2`]);
  });
});

describe("render queue", () => {
  it("displays the same piece names as the builder and sends their original codes to Claude", async () => {
    const project = board("rotulos");
    const ids = ["H1", "C1", "O1", "CTA1", "CIERRE1", "CTA", "OFERTA"];
    await reloop.json("PUT", "/api/scale/rotulos", {
      json: { ...project, fuentes: [{ ...project.fuentes[0], partes: ids.map((id) => ({ id, texto: id, d: 2 })) }] },
    });
    const queue = async (pasos?: { id: string; nota: string }[]) => {
      const [, result] = await reloop.json<{ trabajo: { nombre: string; piezas: string[] } }>(
        "POST",
        "/api/scale/rotulos/render",
        { json: { fuente: "f1", piezas: ids, pasos } },
      );
      return result.trabajo;
    };
    const expected = {
      piezas: ids,
      nombre: "Variante · Gancho 1 + Cuerpo 1 + Oferta 1 + Cierre 1 + Final 1 + Cierre + OFERTA",
    };
    const message =
      "ERROR: difieren los nombres del armador y el pedido. POR QUÉ: los códigos se usan para editar y los nombres para elegir la variante. CÓMO: revisá los dos caminos de queueRender en server/routes/scale.ts.";
    for (const job of [await queue(), await queue(ids.map((id) => ({ id, nota: "Más corto" })))]) {
      assert.deepInclude(job, expected, message);
    }
    const longRecipe = [...ids, ...ids];
    const [, longer] = await reloop.json<{ trabajo: { nombre: string; piezas: string[] } }>(
      "POST",
      "/api/scale/rotulos/render",
      { json: { fuente: "f1", piezas: longRecipe } },
    );
    assert.deepInclude(
      longer.trabajo,
      {
        nombre: "Variante · Gancho 1 + 12 piezas + OFERTA",
        piezas: longRecipe,
      },
      message,
    );
  });

  const diagnosis =
    "ERROR: la cola confundió el pedido anterior con un video disponible. POR QUÉ: hay que regenerar el borrado sin duplicar trabajos activos ni videos restaurados. CÓMO: revisá la deduplicación de queueRender en server/routes/scale.ts.";

  it.each(["trash", "purge"])(
    "replaces a missing delivery after %s and keeps double taps idempotent",
    async (action) => {
      const id = "delivery-" + action;
      const path = `/api/scale/${id}/render`;
      await reloop.json("PUT", `/api/scale/${id}`, { json: board(id) });
      const queue = async () => {
        const [status, answer] = await reloop.json<{ trabajos: Job[]; creados: number }>("POST", path, {
          json: { fuente: "f1", lote: [{ codigo: "VID-1", piezas: ["G1", "C1"] }] },
        });
        assert.equal(status, 200, diagnosis);
        return answer;
      };
      const original = (await queue()).trabajos[0]!;
      const vid = await addVideo(reloop);
      await reloop.json("POST", `${path}/${original.id}/done`, { json: { vid } });
      assert.equal((await queue()).creados, 0, diagnosis);
      await reloop.json("DELETE", `/api/videos/${vid}`);
      await reloop.json("POST", "/api/videos/bulk", { json: { vids: [vid], action: "restore" } });
      assert.equal((await queue()).creados, 0, diagnosis);
      await reloop.json("DELETE", `/api/videos/${vid}`);
      if (action === "purge") await reloop.json("POST", "/api/videos/bulk", { json: { vids: [vid], action } });

      const [first, second] = await Promise.all([queue(), queue()]);
      assert.equal(first.creados + second.creados, 1, diagnosis);
      assert.notEqual(first.trabajos[0]!.id, original.id, diagnosis);
      assert.deepEqual(first.trabajos, second.trabajos, diagnosis);
      assert.equal(first.trabajos[0]!.estado, "pendiente", diagnosis);
    },
  );

  it("requeues a custom variant only after deletion and drops the old delivery", async () => {
    await reloop.json("PUT", "/api/scale/variante", { json: board("variante") });
    const path = "/api/scale/variante/render";
    const [, first] = await reloop.json<{ trabajo: Job }>("POST", path, { json: { fuente: "f1", piezas: ["G1"] } });
    const job = path + "/" + first.trabajo.id;
    const vid = await addVideo(reloop);
    await reloop.json("POST", job + "/done", { json: { vid } });
    assert.equal((await reloop.json("POST", job + "/retry", { json: {} }))[0], 409, diagnosis);
    await reloop.json("DELETE", `/api/videos/${vid}`);
    const regenerate = () => reloop.json<{ trabajo: Job }>("POST", job + "/retry", { json: { vid } });
    const [status, answer] = await regenerate();
    assert.equal(status, 200, diagnosis);
    assert.equal(answer.trabajo.estado, "pendiente", diagnosis);
    assert.notProperty(answer.trabajo, "vid", diagnosis);
    assert.notProperty(answer.trabajo, "listo", diagnosis);

    const [, claimed] = await reloop.json<{ trabajo: Job }>("POST", job + "/claim", { json: { motor: "auto" } });
    assert.equal(claimed.trabajo.estado, "renderizando", diagnosis);
    assert.deepEqual(
      await regenerate(),
      [200, claimed],
      "ERROR: el segundo dispositivo reinició una generación en curso. POR QUÉ: los dos pidieron reemplazar la misma entrega. CÓMO: en moveJob de server/routes/scale.ts compará el vid borrado antes de cambiar el pedido.",
    );
  });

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
          error: "X1 todavía no está grabada: sacala para generar el video",
          omitidos: [
            { codigo: null, nombre: "X1", motivo: "X1 todavía no está grabada: sacala para generar el video" },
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
  const queueDiagnosis =
    "ERROR: el estado del proceso no distingue una cola actualizada. POR QUÉ: otro dispositivo puede regenerar después de borrar. CÓMO: en server/routes/scale.ts devolvé la misma versión que el listado de pedidos solo para el proyecto consultado.";

  it("reports just the requested board's queue version with the helper status", async () => {
    const id = "otra-pantalla";
    const path = "/api/scale/" + id;
    await reloop.json("PUT", path, { json: board(id) });
    const status = () => reloop.json("GET", "/api/scale-helper?board=" + id);
    assert.deepEqual(await status(), [200, { alive: false, queueVersion: null }], queueDiagnosis);
    await reloop.json("POST", path + "/render", { json: { fuente: "f1", piezas: ["G1"] } });
    const [, queue] = await reloop.json<{ queueVersion: string }>("GET", path + "/render");
    assert.isString(queue.queueVersion, queueDiagnosis);
    assert.deepEqual(await status(), [200, { alive: false, queueVersion: queue.queueVersion }], queueDiagnosis);
    assert.equal((await reloop.json("GET", "/api/scale-helper?board=../"))[0], 400, queueDiagnosis);
  });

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
