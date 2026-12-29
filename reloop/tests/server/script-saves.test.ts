// @vitest-environment node
/**
 * Two writers on one script: the page (`POST`, with the `editado` it had) and Claude (`PUT`). A save that another one
 * crosses between its read and its write must never overwrite it. The crossing is made on purpose, with a hook that runs
 * right after the first save's read (as `series.test.ts` does), because two requests at once do not interleave on
 * demand.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IDEAS_KEY } from "../../web/src/server/storage/ideas.ts";
import { app } from "../../web/src/server/app.ts";
import { fail } from "../../web/src/server/http.ts";
import { editScript, newScript, type Script } from "../../web/src/server/storage/preproduction.ts";
import { changeScript, scriptKey } from "../../web/src/server/storage/script-documents.ts";
import { startTestServer, type BucketAccess, type TestServer } from "./server-harness.ts";

let reloop: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

const claudeScript = {
  titulo: "Guion de prueba",
  ganchos: [{ dice: "Primer gancho" }],
  partes: [{ texto: "Primera línea" }, { texto: "Segunda línea" }],
  cierre: "Comentá GUIA.",
  segundos: 30,
};

/** Saves a script as Claude does and returns it. */
async function saveAsClaude(id: string, extra: Record<string, unknown> = {}): Promise<Script> {
  const [status, saved] = await reloop.json<Script>("PUT", `/api/preproduction/scripts/${id}`, {
    json: { ...claudeScript, ...extra },
  });
  expect(status).toBe(200);
  return saved;
}

/** What the page's edit does inside {@link changeScript}: the 409 when it starts from an older version, else the edit. */
const pageEdit =
  (id: string, edit: Record<string, unknown> & { editado_base: number }) =>
  (existing: Script | null): Script => {
    if (!existing) fail(404, "Ese guion no existe (¿lo borraste?)");
    if (Math.abs(edit.editado_base - existing.editado) > 1e-3)
      fail(409, "El guion cambió mientras lo editabas", { conflicto: true, guion: existing });
    return editScript(existing, edit);
  };

/** The test server's bucket with a hook that runs once right after the first read of `key`: what another save does there. */
function bucketWithWriteAfterRead(key: string, between: () => Promise<void>): { VIDEOS: BucketAccess } {
  let crossed = false;
  const bucket = new Proxy(reloop.bucket, {
    get(target, property, receiver) {
      const member = Reflect.get(target, property, receiver);
      if (property !== "get" || typeof member !== "function") return member;
      return async (readKey: string, ...rest: unknown[]) => {
        const read = await member.call(target, readKey, ...rest);
        if (readKey === key && !crossed) {
          crossed = true;
          await between();
        }
        return read;
      };
    },
  });
  return { VIDEOS: bucket as BucketAccess };
}

describe("Reordenar las opciones de un guion", () => {
  const issue =
    "ERROR: Una opción perdió su lugar o sus datos. POR QUÉ: La placa, las tomas y la revisión pertenecen a la frase. CÓMO: Mové la opción completa al guardar el nuevo orden.";
  const invalid =
    "ERROR: Se guardó un movimiento inválido. POR QUÉ: Las posiciones dependen de la versión que se ve. CÓMO: Validá grupo, índices y versión antes de mover.";

  it("mueve el tercer gancho al primero con sus indicaciones y distingue frases idénticas", async () => {
    const id = "20261226-190000";
    const path = `/api/preproduction/scripts/${id}`;
    const initial = await saveAsClaude(id, {
      estado: "en revisión",
      variantes: [
        { dice: "Segundo gancho" },
        {
          dice: "Primer gancho",
          angulo: "Demostración",
          placa: "Resultado",
          tomas: [{ plano: "medio" }],
          como_decirlo: "Con énfasis",
        },
      ],
    });
    const [, reviewed] = await reloop.json<Script>("POST", path, {
      json: { editado_base: initial.editado, phraseReview: { id: "hook-3", vote: "up" } },
    });
    const [status, saved] = await reloop.json<Script>("POST", path, {
      json: { editado_base: reviewed.editado, moveOption: { group: "hook", from: 2, to: 0 } },
    });
    expect(status, `${issue}`).toBe(200);
    expect(saved.ganchos[0], `${issue}`).toStrictEqual(initial.variantes[1]);
    expect(saved.variantes, `${issue}`).toStrictEqual([{ ...initial.ganchos[0], angulo: "" }, initial.variantes[0]]);
    expect(saved.phraseReviews, `${issue}`).toStrictEqual({ "hook-1": { vote: "up" } });
    expect(saved.partes, `${issue}`).toStrictEqual(initial.partes);
    const [, again] = await reloop.json<Script>("GET", path);
    expect(again, `${issue}`).toStrictEqual(saved);
    const [, original] = await reloop.json<Script>("POST", path, {
      json: { editado_base: again.editado, moveOption: { group: "hook", from: 0, to: 2 } },
    });
    expect(original.variantes, `${issue}`).toStrictEqual(initial.variantes);
    expect(original.ganchos, `${issue}`).toStrictEqual(initial.ganchos);
    expect(original.phraseReviews, `${issue}`).toStrictEqual(reviewed.phraseReviews);
  });

  it("las advertencias acompañan a la apertura y al cierre al ordenar y deshacer", async () => {
    const id = "20261226-190017";
    const path = `/api/preproduction/scripts/${id}`;
    const term = { offset: 0, length: 1, opening: 1 };
    const initial = await saveAsClaude(id, {
      variantes: [{ dice: "Otra alternativa" }],
      cierres_extra: ["Chau"],
      cierre_tomas: [{ plano: "medio", dice: "Comentá GUIA." }],
      reviewTerms: [
        { ...term, blockId: "hook-1" },
        { ...term, blockId: "body-1" },
        { ...term, blockId: "closing" },
      ],
    });
    const move = async (script: Script, group: string) =>
      (
        await reloop.json<Script>("POST", path, {
          json: { editado_base: script.editado, moveOption: { group, from: 1, to: 0 } },
        })
      )[1];
    const first = await move(initial, "hook");
    expect(first.reviewTerms, `${issue}`).toStrictEqual(
      ["hook-2", "body-1", "closing"].map((blockId) => ({ ...term, blockId, opening: 2 })),
    );
    const another = await move(first, "closing");
    expect(
      another.reviewTerms?.some((entry) => entry.blockId === "closing"),
      `${issue}`,
    ).toBe(false);
    const roundTrip = await saveAsClaude(id, { ...another, editado_base: another.editado });
    const restored = await move(await move(roundTrip, "closing"), "hook");
    expect(restored.reviewTerms, `${issue}`).toStrictEqual(initial.reviewTerms);
    expect(another.cierre_tomas, `${issue}`).toBeUndefined();
    expect(restored.cierre_tomas, `${issue}`).toStrictEqual(initial.cierre_tomas);
  });

  it("mueve el cierre elegido al final y conserva los votos en la frase", async () => {
    const id = "20261226-190001";
    const path = `/api/preproduction/scripts/${id}`;
    const initial = await saveAsClaude(id, { estado: "en revisión", cierres_extra: ["Texto B", "Texto C"] });
    const [, reviewed] = await reloop.json<Script>("POST", path, {
      json: { editado_base: initial.editado, phraseReview: { id: "closing", vote: "up" } },
    });
    const [, saved] = await reloop.json<Script>("POST", path, {
      json: { editado_base: reviewed.editado, moveOption: { group: "closing", from: 0, to: 2 } },
    });
    expect([saved.cierre, ...saved.cierres_extra], `${issue}`).toStrictEqual(["Texto B", "Texto C", initial.cierre]);
    expect(saved.phraseReviews, `${issue}`).toStrictEqual({ "closing-3": { vote: "up" } });
    expect(saved.ganchos, `${issue}`).toStrictEqual(initial.ganchos);
    const [conflict] = await reloop.json("POST", path, {
      json: { editado_base: reviewed.editado, moveOption: { group: "closing", from: 0, to: 1 } },
    });
    expect(conflict, `${invalid}`).toBe(409);
  });

  it("conserva la cámara de otro cierre cuando se quita una alternativa", async () => {
    const id = "20261226-190034";
    const path = `/api/preproduction/scripts/${id}`;
    const initial = await saveAsClaude(id, {
      cierres_extra: ["Texto B", "Texto C"],
      cierre_tomas: [{ plano: "medio", dice: "Comentá GUIA." }],
    });
    const [, moved] = await reloop.json<Script>("POST", path, {
      json: { editado_base: initial.editado, moveOption: { group: "closing", from: 0, to: 2 } },
    });
    const [, trimmed] = await reloop.json<Script>("POST", path, {
      json: { editado_base: moved.editado, cierres_extra: [initial.cierre] },
    });
    const [, restored] = await reloop.json<Script>("POST", path, {
      json: { editado_base: trimmed.editado, moveOption: { group: "closing", from: 1, to: 0 } },
    });
    expect(restored.cierre_tomas, `${issue}`).toStrictEqual(initial.cierre_tomas);
  });

  it("rechaza los movimientos inválidos sin tocar el documento", async () => {
    const id = "20261226-190002";
    const path = `/api/preproduction/scripts/${id}`;
    const initial = await saveAsClaude(id, { variantes: [{ dice: "Otro gancho" }] });
    const moveOption = { group: "hook", from: 0, to: 1 };
    const edit = { editado_base: initial.editado, moveOption };
    for (const json of [
      { moveOption },
      { ...edit, estado: "grabado" },
      ...[
        null,
        { ...moveOption, group: "body" },
        { ...moveOption, from: -1 },
        { ...moveOption, to: 0.25 },
        { ...moveOption, to: 2 },
        { ...moveOption, from: "0" },
        { ...moveOption, to: 0 },
        { ...moveOption, group: "closing" },
      ].map((invalidMove) => ({ ...edit, moveOption: invalidMove })),
    ]) {
      const [status] = await reloop.json("POST", path, { json });
      expect(status, `${invalid}`).toBe(400);
    }
    const [, after] = await reloop.json("GET", path);
    expect(after, `${invalid}`).toStrictEqual(initial);
  });
});

describe("saving a script that another save crosses", () => {
  it("an edit of the page does not overwrite what Claude saved after it read: it reads again and answers the 409", async () => {
    const id = "20261208-100000";
    const original = await saveAsClaude(id);
    const env = bucketWithWriteAfterRead(scriptKey(id), async () => {
      await saveAsClaude(id, { titulo: "El de Claude" });
    });

    const outcome = await changeScript(
      env as never,
      id,
      pageEdit(id, { titulo: "El de la página", editado_base: original.editado }),
      { author: "person" },
    ).catch((error: unknown) => error);

    expect(
      outcome,
      "ERROR: la edición vieja de la página pisó lo que guardó Claude. POR QUÉ: se pierde el trabajo de Claude sin aviso. CÓMO: changeScript (web/src/server/storage/script-documents.ts) tiene que escribir con put condicional (etagMatches) y, si cruzó otro guardado, leer de nuevo y evaluar el cambio sobre lo que hay.",
    ).toMatchObject({ status: 409 });
    expect((await reloop.json<Script>("GET", `/api/preproduction/scripts/${id}`))[1].titulo).toBe("El de Claude");
  });

  it("a save of Claude crossed by an edit of the page keeps both: it is evaluated on what the page left", async () => {
    const id = "20261208-100100";
    const original = await saveAsClaude(id, { estado: "por grabar", recursos: { mensaje: "Una guía" } });
    const env = bucketWithWriteAfterRead(scriptKey(id), async () => {
      await reloop.json("POST", `/api/preproduction/scripts/${id}`, {
        json: { estado: "grabado", editado_base: original.editado },
      });
    });

    const saved = await changeScript(
      env as never,
      id,
      (existing) => newScript({ ...claudeScript, titulo: "Reescrito" }, id, existing),
      { author: "claude" },
    );

    const [, stored] = await reloop.json<Script>("GET", `/api/preproduction/scripts/${id}`);
    expect(
      [stored.titulo, stored.estado, stored.editado],
      "ERROR: un guardado de Claude cruzado por la página perdió el cambio de la página. POR QUÉ: «Ya lo grabé» se desharía solo. CÓMO: changeScript (web/src/server/storage/script-documents.ts) vuelve a leer y evalúa el cambio sobre lo que hay.",
    ).toEqual(["Reescrito", "grabado", saved.editado]);
    expect(stored.recursos?.mensaje).toBe("Una guía");
  });

  it("every save moves «editado» strictly forward, even two in the same millisecond", async () => {
    const id = "20261208-100200";
    const marks: number[] = [(await saveAsClaude(id)).editado];
    for (let attempt = 0; attempt < 6; attempt++) marks.push((await saveAsClaude(id)).editado);
    expect(
      marks.slice(1).every((mark, index) => mark - marks[index]! >= 0.005),
      "ERROR: dos guardados seguidos dejaron el mismo «editado». POR QUÉ: la página no distingue una versión de otra y el 409 no salta. CÓMO: nextEdited (web/src/server/storage/preproduction.ts) suma al menos 0,01 s.",
    ).toBe(true);
  });

  it("does not create again a script that was deleted after the edit read it", async () => {
    const id = "20261208-100300";
    const original = await saveAsClaude(id);
    const env = bucketWithWriteAfterRead(scriptKey(id), async () => {
      await reloop.json("DELETE", `/api/preproduction/scripts/${id}`);
    });
    const outcome = await changeScript(
      env as never,
      id,
      pageEdit(id, { titulo: "Tarde", editado_base: original.editado }),
      { author: "person" },
    ).catch((error: unknown) => error);
    expect(outcome).toMatchObject({ status: 404 });
    expect(await reloop.bucket.get(scriptKey(id))).toBeNull();
  });
});

describe("La decisión de pasar a grabación", () => {
  const headers = { "x-reloop-author": "claude" };
  const issue =
    "ERROR: el asistente habilitó la grabación. POR QUÉ: solo la persona puede aprobar el guion. CÓMO: comprobá el autor y el estado en cada intento de guardado.";

  it.each(["POST", "PUT"] as const)("rechaza la aprobación por %s sin modificar el guion", async (method) => {
    const id = method === "POST" ? "20261229-150001" : "20261229-150002";
    const path = "/api/preproduction/scripts/" + id;
    const original = await saveAsClaude(id);
    const [blocked] = await reloop.json(method, path, {
      headers,
      json: { ...(method === "PUT" ? claudeScript : {}), estado: "por grabar" },
    });
    expect(blocked, `${issue}`).toBe(409);
    expect((await reloop.json("GET", path))[1], `${issue}`).toEqual(original);
    const [ok, approved] = await reloop.json<Script>("POST", path, {
      json: { estado: "por grabar", editado_base: original.editado },
    });
    expect([ok, approved.estado], `${issue}`).toEqual([200, "por grabar"]);
    const [, updated] = await reloop.json<Script>("PUT", path, {
      headers,
      json: { ...claudeScript, cierre: "Cambiá la última línea." },
    });
    expect(updated.estado, `${issue}`).toBe("en revisión");
  });

  it("un guion ya grabado tampoco vuelve a Por grabar por orden del asistente", async () => {
    const id = "20261229-150005";
    const path = "/api/preproduction/scripts/" + id;
    const original = await saveAsClaude(id, { estado: "grabado" });
    const [status] = await reloop.json("POST", path, { headers, json: { estado: "por grabar" } });
    expect(status, `${issue}`).toBe(409);
    expect((await reloop.json("GET", path))[1], `${issue}`).toEqual(original);
  });

  it("no empieza la idea si la persona devolvió el guion a revisión durante el guardado", async () => {
    const id = "20261229-150006";
    const path = "/api/preproduction/scripts/" + id;
    const original = await saveAsClaude(id, { estado: "por grabar" });
    const [, idea] = await reloop.json<{ id: string }>("POST", "/api/ideas", { json: { title: "Planillas" } });
    const env = bucketWithWriteAfterRead(scriptKey(id), async () => {
      const [status] = await reloop.json("POST", path, {
        json: { estado: "en revisión", editado_base: original.editado },
      });
      expect(status, `${issue}`).toBe(200);
    });
    const response = await app.request(
      "http://127.0.0.1" + path,
      {
        method: "PUT",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ ...claudeScript, estado: "por grabar", idea_id: idea.id }),
      },
      { ...reloop.bindings, ...env, LOCAL_MODE: "1" },
    );
    const [, list] = await reloop.json<{ ideas: { id: string; status: string }[] }>("GET", "/api/ideas");
    const [, current] = await reloop.json<Script>("GET", path);
    expect(
      [response.status, current.estado, current.idea_id, list.ideas.find((row) => row.id === idea.id)?.status],
      "ERROR: se empezó una idea sin guion. POR QUÉ: la persona volvió a revisión mientras se guardaba. CÓMO: iniciá la idea después de confirmar el guion.",
    ).toEqual([409, "en revisión", "", "new"]);
  });

  it("avisa si la idea se borró después de validarla sin pedir que se guarde el guion dos veces", async () => {
    const path = "/api/preproduction/scripts/20261229-150007";
    const [, idea] = await reloop.json<{ id: string }>("POST", "/api/ideas", { json: { title: "Origen temporal" } });
    const env = bucketWithWriteAfterRead(IDEAS_KEY, async () => {
      const [status] = await reloop.json("DELETE", "/api/ideas/" + idea.id);
      expect(status, `${issue}`).toBe(200);
    });
    const response = await app.request(
      "http://127.0.0.1" + path,
      {
        method: "PUT",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ ...claudeScript, idea_id: idea.id }),
      },
      { ...reloop.bindings, ...env, LOCAL_MODE: "1" },
    );
    const [, current] = await reloop.json<Script>("GET", path);
    expect(
      [response.status, await response.json()],
      "ERROR: no se informó el resultado parcial. POR QUÉ: reintentar puede duplicar el guion. CÓMO: devolvé el documento guardado y un aviso sobre la idea.",
    ).toEqual([200, { ...current, aviso_idea: expect.stringContaining("Ideas") }]);
  });

  it.each(["por grabar", "grabado"])("un alta del asistente no puede empezar en %s", async (estado) => {
    const path = "/api/preproduction/scripts/" + (estado === "grabado" ? "20261229-150003" : "20261229-150004");
    const [status] = await reloop.json("PUT", path, { headers, json: { ...claudeScript, estado } });
    expect(status, `${issue}`).toBe(409);
    expect((await reloop.json("GET", path))[0], `${issue}`).toBe(404);
  });
});
