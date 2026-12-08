// @vitest-environment node
/**
 * Two writers on one script: the page (`POST`, with the `editado` it had) and Claude (`PUT`). A save that another one
 * crosses between its read and its write must never overwrite it. The crossing is made on purpose, with a hook that runs
 * right after the first save's read (as `series.test.ts` does), because two requests at once do not interleave on
 * demand.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  ganchos: [{ dice: "Primer gancho", sugerido: true }],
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
    ).catch((error: unknown) => error);

    expect(
      outcome,
      "ERROR: la edición vieja de la página pisó lo que guardó Claude. POR QUÉ: se pierde el trabajo de Claude sin aviso. CÓMO: changeScript (web/src/server/storage/script-documents.ts) tiene que escribir con put condicional (etagMatches) y, si cruzó otro guardado, leer de nuevo y evaluar el cambio sobre lo que hay.",
    ).toMatchObject({ status: 409 });
    expect((await reloop.json<Script>("GET", `/api/preproduction/scripts/${id}`))[1].titulo).toBe("El de Claude");
  });

  it("a save of Claude crossed by an edit of the page keeps both: it is evaluated on what the page left", async () => {
    const id = "20261208-100100";
    const original = await saveAsClaude(id, { para_grabar: { porque: "Primera razón" } });
    const env = bucketWithWriteAfterRead(scriptKey(id), async () => {
      await reloop.json("POST", `/api/preproduction/scripts/${id}`, {
        json: { estado: "grabado", editado_base: original.editado },
      });
    });

    const saved = await changeScript(env as never, id, (existing) =>
      newScript({ ...claudeScript, titulo: "Reescrito" }, id, existing),
    );

    const [, stored] = await reloop.json<Script>("GET", `/api/preproduction/scripts/${id}`);
    expect(
      [stored.titulo, stored.estado, stored.editado],
      "ERROR: un guardado de Claude cruzado por la página perdió el cambio de la página. POR QUÉ: «Ya lo grabé» se desharía solo. CÓMO: changeScript (web/src/server/storage/script-documents.ts) vuelve a leer y evalúa el cambio sobre lo que hay.",
    ).toEqual(["Reescrito", "grabado", saved.editado]);
    expect(stored.para_grabar?.porque).toBe("Primera razón");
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
    ).catch((error: unknown) => error);
    expect(outcome).toMatchObject({ status: 404 });
    expect(await reloop.bucket.get(scriptKey(id))).toBeNull();
  });
});
