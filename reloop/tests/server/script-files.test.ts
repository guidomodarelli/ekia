// @vitest-environment node
/**
 * The files of «Recursos para compartir»: uploaded to the bucket (`POST /api/preproduction/scripts/<id>/files`), listed in
 * the script (`recursos.archivos`) and served to see and download (`GET …/files/<fileId>`), from the computer and from the
 * phone with the same access control as the rest of the script. Nothing a browser could run is kept or served inline.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_RESOURCE_FILES, MAX_RESOURCE_FILE_BYTES } from "../../web/src/server/storage/recording-limits.ts";
import { deleteScriptFiles } from "../../web/src/server/storage/script-files.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let withPhoneDoor: TestServer;
let online: TestServer;
const PHONE_DOOR_KEY = "door-key-for-tests";

beforeAll(async () => {
  reloop = await startTestServer();
  withPhoneDoor = await startTestServer({ LOCAL_MODE: "1", PHONE_DOOR_KEY });
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await withPhoneDoor.stop();
  await online.stop();
});

const SCRIPT_ID = "20261208-140000";
const script = {
  titulo: "Guion con recursos",
  ganchos: [{ dice: "Primer gancho" }],
  partes: [{ texto: "Primera línea" }, { texto: "Segunda línea" }],
  cierre: "Comentá GUIA.",
  segundos: 30,
  pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" },
};

type FileEntry = { id: string; nombre: string; tipo: string; bytes: number };
type Saved = { editado: number; recursos: { archivos: FileEntry[]; mensaje: string; pregunta: string } };

const bytesOf = (...parts: (number[] | string)[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === "string" ? [...new TextEncoder().encode(part)] : part)));
const PNG = (extra = "") => bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `IHDR-de-prueba${extra}`);
const PDF = (extra = "") => bytesOf(`%PDF-1.4\n% de prueba ${extra}\n%%EOF`);
const JPEG = bytesOf([0xff, 0xd8, 0xff, 0xe0], "JFIF-de-prueba");
const GIF = bytesOf("GIF89a", [1, 0, 1, 0]);
const WEBP = bytesOf("RIFF", [4, 0, 0, 0], "WEBPVP8 ");
const HTML = bytesOf("<!doctype html><script>alert(document.domain)</script>");
const SVG = bytesOf('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');

/** The first 32 hex characters of the SHA-256 of `bytes`: the id the server gives a file. */
async function idOfBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

const upload = (
  bytes: Uint8Array,
  name: string,
  { scriptId = SCRIPT_ID, server = reloop, type = "application/octet-stream" } = {},
) =>
  server.json<FileEntry & { error?: string }>(
    "POST",
    `/api/preproduction/scripts/${scriptId}/files?name=${encodeURIComponent(name)}`,
    { body: bytes as BodyInit, headers: { "content-type": type } },
  );
const saveScript = (extra: Record<string, unknown> = {}, scriptId = SCRIPT_ID) =>
  reloop.json<Saved & { error?: string }>("PUT", `/api/preproduction/scripts/${scriptId}`, {
    json: { ...script, ...extra },
  });
const fileUrl = (fileId: string, scriptId = SCRIPT_ID) => `/api/preproduction/scripts/${scriptId}/files/${fileId}`;
const storedFiles = async (scriptId = SCRIPT_ID) =>
  (await reloop.bucket.list({ prefix: `preproduction/files/${scriptId}/` })).objects.map((object) => object.key);

describe("uploading a file", () => {
  it("keeps a PDF and an image, answers what the script lists and gives the file the id of its content", async () => {
    const [pdfStatus, pdf] = await upload(PDF("guía"), "Guía de arranque.pdf");
    expect([pdfStatus, pdf]).toEqual([
      200,
      {
        id: await idOfBytes(PDF("guía")),
        nombre: "Guía de arranque.pdf",
        tipo: "application/pdf",
        bytes: PDF("guía").length,
      },
    ]);
    const [pngStatus, png] = await upload(PNG(), "plantilla.png");
    expect([pngStatus, png.tipo, png.bytes]).toEqual([200, "image/png", PNG().length]);
    for (const [bytes, name, type] of [
      [JPEG, "foto.jpg", "image/jpeg"],
      [GIF, "animacion.gif", "image/gif"],
      [WEBP, "captura.webp", "image/webp"],
    ] as const) {
      const [status, entry] = await upload(bytes, name, { scriptId: "20261208-140001" });
      expect([status, entry.tipo]).toEqual([200, type]);
    }
  });

  it("uploading the same content again keeps one object, whatever its name", async () => {
    const before = await storedFiles();
    const [status, again] = await upload(PDF("guía"), "Otro nombre.pdf");
    expect([status, again.id]).toEqual([200, await idOfBytes(PDF("guía"))]);
    expect(await storedFiles()).toEqual(before);
  });

  it("takes the type from the file's own bytes, not from what the sender says", async () => {
    const [status, entry] = await upload(PNG("2"), "falso.pdf", { type: "application/pdf" });
    expect([status, entry.tipo, entry.nombre]).toEqual([200, "image/png", "falso.pdf.png"]);
  });

  it.each([
    ["an HTML page", HTML, "pagina.html"],
    ["an HTML page that says it is an image", HTML, "pagina.png"],
    ["an SVG", SVG, "dibujo.svg"],
    ["a program", bytesOf("MZ", [0x90, 0, 3, 0]), "programa.exe"],
    ["an empty file", bytesOf(), "vacio.png"],
  ])("refuses %s, keeping nothing", async (_name, bytes, name) => {
    const before = await storedFiles();
    const [status, answer] = await upload(bytes, name, { type: "image/png" });
    expect(
      status,
      `ERROR: Reloop aceptó ${_name} como recurso. POR QUÉ: servido desde el origen de Reloop podría ejecutarse en la página y leer los guiones y los videos. CÓMO: storeScriptFile (web/src/server/storage/script-files.ts) solo guarda lo que sniffFileType reconoce por sus primeros bytes (RESOURCE_FILE_TYPES en recording-limits.ts), nunca por el tipo que dice quien lo manda.`,
    ).toBe(400);
    expect(answer.error).toMatch(/imagen \(PNG, JPG, WEBP o GIF\) o un PDF|vacío/);
    expect(await storedFiles()).toEqual(before);
  });

  it("refuses a file over the size limit with a 413 that says the limit", async () => {
    const [status, answer] = await upload(
      bytesOf(
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        Array.from({ length: MAX_RESOURCE_FILE_BYTES }, () => 0),
      ),
      "enorme.png",
    );
    expect(
      [status, answer.error],
      "ERROR: se aceptó un archivo por encima del tope. POR QUÉ: el worker lo lee entero en memoria y puede caerse. CÓMO: refuseHeavyFile y storeScriptFile (web/src/server/storage/script-files.ts) usan MAX_RESOURCE_FILE_BYTES.",
    ).toEqual([413, expect.stringContaining("hasta 10 MB")]);
  });

  it("cleans the name: no paths, no characters a download name cannot have, the right extension", async () => {
    const [, dotted] = await upload(PNG("3"), "../../etc/pasá:wd?.png");
    expect(dotted.nombre).toBe("pasá wd.png");
    const [, bare] = await upload(PNG("4"), "");
    expect(bare.nombre).toBe("archivo.png");
    const [, long] = await upload(PNG("5"), `${"a".repeat(300)}.png`);
    expect(long.nombre).toHaveLength(120);
    expect(long.nombre.endsWith(".png")).toBe(true);
  });

  it("keeps every file that goes up, however many: only the list of the script has a limit", async () => {
    const scriptId = "20261208-140002";
    for (let index = 0; index < MAX_RESOURCE_FILES * 2 + 2; index++) {
      expect(
        (await upload(PNG(`lote ${index}`), `lote-${index}.png`, { scriptId }))[0],
        "ERROR: una subida se rechazó por la cantidad de archivos guardados. POR QUÉ: sin limpieza de sueltos, un tope de guardados terminaría bloqueando las subidas de un guion que se edita seguido. CÓMO: storeScriptFile (web/src/server/storage/script-files.ts) no pone tope a lo subido; el único tope es MAX_RESOURCE_FILES listados.",
      ).toBe(200);
    }
    expect(await storedFiles(scriptId)).toHaveLength(MAX_RESOURCE_FILES * 2 + 2);
  });

  it("is only on the computer, and only for a real script id", async () => {
    expect((await upload(PNG(), "a.png", { server: online }))[0]).toBe(404);
    expect((await upload(PNG(), "a.png", { scriptId: "no-es-un-id" }))[0]).toBe(404);
  });
});

describe("the files of a script", () => {
  let saved: Saved;
  let pdfId: string;
  let pngId: string;

  it("a script lists the files it names: the name, type and size come from what was uploaded", async () => {
    pdfId = await idOfBytes(PDF("guía"));
    pngId = await idOfBytes(PNG());
    const [status, answer] = await saveScript({
      recursos: { archivos: [{ id: pdfId, nombre: "Guía para compartir.pdf" }, { id: pngId }], mensaje: "Te la mando" },
    });
    expect(status).toBe(200);
    saved = answer;
    expect(saved.recursos.archivos).toEqual([
      { id: pdfId, nombre: "Guía para compartir.pdf", tipo: "application/pdf", bytes: PDF("guía").length },
      { id: pngId, nombre: "plantilla.png", tipo: "image/png", bytes: PNG().length },
    ]);
  });

  it("saving the same script again does not duplicate its files, and without «archivos» keeps them", async () => {
    const [, twice] = await saveScript({ recursos: { archivos: saved.recursos.archivos.map(({ id }) => ({ id })) } });
    expect(twice.recursos.archivos.map((entry) => [entry.id, entry.nombre])).toEqual([
      [pdfId, "Guía para compartir.pdf"],
      [pngId, "plantilla.png"],
    ]);
    const [, without] = await saveScript({ recursos: { mensaje: "Otro mensaje" } });
    expect(without.recursos.archivos).toHaveLength(2);
    const [, plain] = await saveScript();
    expect(plain.recursos.archivos).toHaveLength(2);
    expect((await storedFiles()).length).toBeGreaterThanOrEqual(2);
    // the same file listed twice counts once
    const sameFile = await saveScript({ recursos: { archivos: [{ id: pdfId }, { id: pdfId }, { id: pngId }] } });
    expect(sameFile[1].recursos.archivos.map((entry) => entry.id)).toEqual([pdfId, pngId]);
  });

  it("refuses a file that was not uploaded or an id that is not one, saving nothing", async () => {
    const [missing, missingAnswer] = await saveScript({ recursos: { archivos: [{ id: "a".repeat(32) }] } });
    expect([missing, missingAnswer.error]).toEqual([400, expect.stringContaining("no está subido")]);
    const [wrongId, wrongAnswer] = await saveScript({ recursos: { archivos: [{ id: "../x" }] } });
    expect([wrongId, wrongAnswer.error]).toEqual([400, expect.stringContaining("no es un id de archivo")]);
    const [notList, notListAnswer] = await saveScript({ recursos: { archivos: "x" } });
    expect([notList, notListAnswer.error]).toEqual([400, "«recursos.archivos» tiene que ser una lista de archivos"]);
    const [, current] = await reloop.json<Saved>("GET", `/api/preproduction/scripts/${SCRIPT_ID}`);
    expect(current.recursos.archivos).toHaveLength(2);
  });

  it("refuses more files than a script can list", async () => {
    const scriptId = "20261208-140003";
    const ids: { id: string }[] = [];
    for (let index = 0; index <= MAX_RESOURCE_FILES; index++) {
      const [, entry] = await upload(PNG(`hoja ${index}`), `hoja-${index}.png`, { scriptId });
      ids.push({ id: entry.id });
    }
    const [status, answer] = await saveScript({ recursos: { archivos: ids } }, scriptId);
    expect([status, answer.error]).toEqual([400, expect.stringContaining(`hasta ${MAX_RESOURCE_FILES}`)]);
  });

  it("serves it to see (inline, its own type, nothing sniffed or run) and to download, with names that have accents and spaces", async () => {
    const view = await reloop.request("GET", fileUrl(pdfId));
    expect(view.status).toBe(200);
    expect(
      Object.fromEntries(view.headers),
      "ERROR: el archivo se sirvió sin nosniff o con otro tipo. POR QUÉ: el navegador podría adivinar HTML y ejecutarlo en el origen de Reloop. CÓMO: la ruta GET /api/preproduction/scripts/:id/files/:fileId (web/src/server/routes/preproduction.ts) manda el tipo guardado y x-content-type-options: nosniff.",
    ).toMatchObject({
      "content-type": "application/pdf",
      "x-content-type-options": "nosniff",
      "content-length": String(PDF("guía").length),
    });
    expect(view.headers.get("content-disposition")).toBe(
      `inline; filename="Guia para compartir.pdf"; filename*=UTF-8''Gu%C3%ADa%20para%20compartir.pdf`,
    );
    expect(new Uint8Array(await view.arrayBuffer())).toEqual(PDF("guía"));
    expect(view.headers.get("access-control-allow-origin")).toBeNull();

    const download = await reloop.request("GET", `${fileUrl(pdfId)}?download=1`);
    expect(download.headers.get("content-disposition")).toBe(
      `attachment; filename="Guia para compartir.pdf"; filename*=UTF-8''Gu%C3%ADa%20para%20compartir.pdf`,
    );
  });

  it("an image never runs as a page: it carries a sandbox", async () => {
    const image = await reloop.request("GET", fileUrl(pngId));
    expect([image.status, image.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(
      image.headers.get("content-security-policy"),
      "ERROR: una imagen se sirvió sin sandbox. POR QUÉ: abierta sola en una pestaña no debe poder correr nada en el origen de Reloop. CÓMO: la ruta de archivos (web/src/server/routes/preproduction.ts) manda content-security-policy con sandbox para las imágenes.",
    ).toContain("sandbox");
  });

  it("does not serve what the script does not list, nor a file of a script that is not there", async () => {
    const [, orphan] = await upload(PNG("sin guion"), "suelto.png");
    expect(
      (await reloop.request("GET", fileUrl(orphan.id))).status,
      "ERROR: se sirvió un archivo que ningún guion lista. POR QUÉ: cualquiera con el id vería archivos que nadie compartió. CÓMO: la ruta GET de archivos (web/src/server/routes/preproduction.ts) solo sirve lo que el guion lista.",
    ).toBe(404);
    expect(
      (await reloop.request("GET", fileUrl(pdfId, "20261208-149999"))).status,
      "ERROR: se sirvió un archivo de un guion que no existe. CÓMO: la ruta GET de archivos lee el guion antes de servir.",
    ).toBe(404);
    expect(
      (await reloop.request("GET", fileUrl("../../x"))).status,
      "ERROR: un id de archivo con rutas llegó al almacén. POR QUÉ: podría leer otras claves. CÓMO: isFileId (web/src/server/storage/script-files.ts) acepta solo 32 hex.",
    ).toBe(404);
  });

  it("is open to the phone's door with its key and closed to anyone else on the network, like the script itself", async () => {
    const scriptId = "20261208-140004";
    const [, entry] = await upload(PDF("celu"), "para el celu.pdf", { scriptId, server: withPhoneDoor });
    await withPhoneDoor.json("PUT", `/api/preproduction/scripts/${scriptId}`, {
      json: { ...script, recursos: { archivos: [{ id: entry.id }] } },
    });
    const fromNetwork = `http://192.168.1.50:8795${fileUrl(entry.id, scriptId)}`;
    const throughDoor = await withPhoneDoor.request("GET", fromNetwork, {
      headers: { "x-phone-door": PHONE_DOOR_KEY },
    });
    expect([throughDoor.status, throughDoor.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect((await withPhoneDoor.request("GET", fromNetwork)).status).toBe(403);
    expect(
      (await withPhoneDoor.request("GET", fromNetwork, { headers: { "x-phone-door": "otra-clave" } })).status,
    ).toBe(403);
    expect((await online.request("GET", fileUrl(entry.id, scriptId))).status).toBe(404);
  });
});

describe("what happens to the files when the script changes", () => {
  const FILES_SCRIPT = "20261208-150000";

  async function scriptWithTwoFiles(): Promise<{ first: FileEntry; second: FileEntry; editado: number }> {
    const [, first] = await upload(PNG("uno"), "uno.png", { scriptId: FILES_SCRIPT });
    const [, second] = await upload(PNG("dos"), "dos.png", { scriptId: FILES_SCRIPT });
    const [, saved] = await saveScript({ recursos: { archivos: [{ id: first.id }, { id: second.id }] } }, FILES_SCRIPT);
    return { first, second, editado: saved.editado };
  }

  it("the page removes one: the script stops listing it and it is no longer served", async () => {
    const { first, second, editado } = await scriptWithTwoFiles();
    const [status, edited] = await reloop.json<Saved>("POST", `/api/preproduction/scripts/${FILES_SCRIPT}`, {
      json: { recursos: { archivos: [{ id: second.id }] }, editado_base: editado },
    });
    expect([status, edited.recursos.archivos.map((entry) => entry.id)]).toEqual([200, [second.id]]);
    expect((await reloop.request("GET", fileUrl(first.id, FILES_SCRIPT))).status).toBe(404);
    expect((await reloop.request("GET", fileUrl(second.id, FILES_SCRIPT))).status).toBe(200);
  });

  it("an edit that lists a file that is gone is refused, not saved pointing at nothing", async () => {
    const [, current] = await reloop.json<Saved>("GET", `/api/preproduction/scripts/${FILES_SCRIPT}`);
    const [status, answer] = await reloop.json<{ error: string }>(
      "POST",
      `/api/preproduction/scripts/${FILES_SCRIPT}`,
      {
        json: { recursos: { archivos: [{ id: "b".repeat(32) }] }, editado_base: current.editado },
      },
    );
    expect(
      [status, answer.error],
      "ERROR: se guardó un guion que lista un archivo que no existe. POR QUÉ: «Ver» daría 404 para siempre. CÓMO: settleScriptFiles (web/src/server/storage/script-files.ts) comprueba cada archivo antes del put.",
    ).toEqual([400, expect.stringContaining("no está subido")]);
  });

  it("a save that stops listing a file never deletes it: another writer can list it again and it is seen", async () => {
    const scriptId = "20261208-150100";
    const [, entry] = await upload(PNG("cruce"), "cruce.png", { scriptId });
    const [, listed] = await saveScript({ estado: "por grabar", recursos: { archivos: [{ id: entry.id }] } }, scriptId);
    // one writer removes it from the list; the other uploads the same content again and lists it
    await reloop.json("POST", `/api/preproduction/scripts/${scriptId}`, {
      json: { recursos: { archivos: [] }, editado_base: listed.editado },
    });
    expect(
      await storedFiles(scriptId),
      "ERROR: un guardado que quitó el archivo de la lista lo borró del almacén. POR QUÉ: otro escritor que lo vuelve a subir y listar quedaría apuntando a nada. CÓMO: no hay limpieza de sueltos (se quitó sweepScriptFiles): los archivos de un guion solo se borran al vaciar la papelera (deleteScriptFiles).",
    ).toHaveLength(1);
    await upload(PNG("cruce"), "cruce.png", { scriptId });
    const [status] = await saveScript({ recursos: { archivos: [{ id: entry.id }] } }, scriptId);
    expect(status).toBe(200);
    const seen = await reloop.request("GET", fileUrl(entry.id, scriptId));
    expect([seen.status, new Uint8Array(await seen.arrayBuffer())]).toEqual([200, PNG("cruce")]);
    const [editStatus] = await reloop.json("POST", `/api/preproduction/scripts/${scriptId}`, {
      json: { estado: "grabado" },
    });
    expect(editStatus).toBe(200);
  });

  it("a script refused for listing a file that was not uploaded leaves its idea as it was", async () => {
    const [, idea] = await reloop.json<{ id: string }>("POST", "/api/ideas", { json: { title: "Una idea" } });
    const statusOfIdea = async () =>
      (await reloop.json<{ ideas: { id: string; status: string }[] }>("GET", "/api/ideas"))[1].ideas.find(
        (one) => one.id === idea.id,
      )?.status;

    const [status] = await saveScript(
      { idea_id: idea.id, recursos: { archivos: [{ id: "c".repeat(32) }] } },
      "20261208-150160",
    );

    expect(status).toBe(400);
    expect(
      await statusOfIdea(),
      "ERROR: un guion rechazado (400) dejó su idea en «doing». POR QUÉ: la idea queda como en curso sin guion y la persona no la vuelve a ver como nueva. CÓMO: en el PUT de web/src/server/routes/preproduction.ts, comprobá todo lo que puede rechazar el guion (settleScriptFiles incluido) antes de startIdeaForScript.",
    ).toBe("new");
    expect((await reloop.json("GET", "/api/preproduction/scripts/20261208-150160"))[0]).toBe(404);
  });

  it("emptying the trash deletes every file of the script, across all the pages of the listing", async () => {
    const stored = new Map<string, number>(
      Array.from({ length: 5 }, (_, index) => [`preproduction/files/20261208-150150/${"a".repeat(31)}${index}`, 1]),
    );
    stored.set("preproduction/files/20261208-150151/otro", 1); // another script's: it stays
    const pagedBucket = {
      async list(options: { prefix?: string; cursor?: string }) {
        const keys = [...stored.keys()].filter(
          (key) => key.startsWith(options.prefix ?? "") && key > (options.cursor ?? ""),
        );
        const page = keys.slice(0, 2);
        const truncated = keys.length > 2;
        return { objects: page.map((key) => ({ key })), truncated, cursor: truncated ? page.at(-1) : undefined };
      },
      async delete(key: string) {
        stored.delete(key);
      },
    };
    await deleteScriptFiles({ VIDEOS: pagedBucket } as never, "20261208-150150");
    expect(
      [...stored.keys()],
      "ERROR: vaciar la papelera dejó archivos del guion en el almacén. POR QUÉ: sin limpieza de sueltos hay más archivos que los listados, y el listado de R2 viene por páginas: solo se borraba la primera. CÓMO: deleteScriptFiles (web/src/server/storage/script-files.ts) recorre todas las páginas con truncated y cursor.",
    ).toEqual(["preproduction/files/20261208-150151/otro"]);
  });

  it("deleting a script and bringing it back keeps its files; the trash emptying them takes them away", async () => {
    const scriptId = "20261208-150200";
    const [, entry] = await upload(PDF("papelera"), "papelera.pdf", { scriptId });
    await saveScript({ recursos: { archivos: [{ id: entry.id }] } }, scriptId);

    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [scriptId] } });
    expect((await reloop.request("GET", fileUrl(entry.id, scriptId))).status).toBe(404); // the script is in the trash
    expect(await storedFiles(scriptId)).toHaveLength(1);
    await reloop.json("POST", "/api/preproduction/restore", { json: { ids: [scriptId] } });
    const restored = await reloop.request("GET", fileUrl(entry.id, scriptId));
    expect([restored.status, new Uint8Array(await restored.arrayBuffer())]).toEqual([200, PDF("papelera")]);

    // sent to the trash again and left there more than 7 days: the next trash cleaning takes script and files
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [scriptId] } });
    const trashKey = `preproduction/trash/${scriptId}.json`;
    const trashed = await (await reloop.bucket.get(trashKey))!.json<Record<string, unknown>>();
    await reloop.bucket.put(trashKey, JSON.stringify({ ...trashed, borrado: Date.now() / 1000 - 8 * 86400 }));
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [] } });
    expect(await reloop.bucket.get(trashKey)).toBeNull();
    expect(await storedFiles(scriptId)).toEqual([]);
  });

  it("emptying an expired copy in the trash never takes the files of a live script with the same id", async () => {
    const scriptId = "20261208-150300";
    const [, entry] = await upload(PDF("vivo"), "vivo.pdf", { scriptId });
    await saveScript({ recursos: { archivos: [{ id: entry.id }] } }, scriptId);
    // deleted, then saved again with the same id (`preproduction.py save --id`): the live script and the trash copy coexist
    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [scriptId] } });
    await saveScript({ recursos: { archivos: [{ id: entry.id }] } }, scriptId);
    const trashKey = `preproduction/trash/${scriptId}.json`;
    const trashed = await (await reloop.bucket.get(trashKey))!.json<Record<string, unknown>>();
    await reloop.bucket.put(trashKey, JSON.stringify({ ...trashed, borrado: Date.now() / 1000 - 8 * 86400 }));

    await reloop.json("POST", "/api/preproduction/delete", { json: { ids: [] } });

    expect(await reloop.bucket.get(trashKey)).toBeNull();
    expect(
      await storedFiles(scriptId),
      "ERROR: al vencer la copia de la papelera se borraron los archivos de un guion vivo con el mismo id. POR QUÉ: «Ver» y «Descargar» darían 404 y el recurso se perdería sin aviso. CÓMO: deleteScriptFiles (web/src/server/storage/script-files.ts) solo borra si no queda un guion vivo con ese id.",
    ).toHaveLength(1);
    expect((await reloop.request("GET", fileUrl(entry.id, scriptId))).status).toBe(200);
  });
});
