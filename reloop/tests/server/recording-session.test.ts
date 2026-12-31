// @vitest-environment node
/** The recording session is shared between the desktop, the phone and the script editor. */
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
import { newScript } from "../../web/src/server/storage/preproduction.ts";
import {
  applyRecordingCommand,
  recordingSummary,
  recordingView,
} from "../../web/src/server/storage/recording-session.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer({ LOCAL_MODE: "1", PHONE_DOOR_KEY: "test-door" });
});
afterAll(async () => {
  await server.stop();
});

const script = {
  estado: "por grabar",
  titulo: "Encontrá el archivo",
  ritmo: 2.4,
  ganchos: [{ dice: "¿Perdiste el <em>archivo</em>?" }],
  variantes: [{ dice: "Ayer perdí mi archivo." }, { dice: "¿Otra vez buscando el archivo?" }],
  partes: [
    {
      texto: "Abrí el buscador.",
      pantalla: "Búsqueda por fecha",
      formato: "iphone",
      tomas: [{ plano: "pantalla", accion: "Tocá la lupa" }],
    },
    { texto: "Elegí la fecha de ayer." },
  ],
  cierre: "¿Qué estabas buscando?",
  cierres_extra: ["¿Qué buscarías vos?"],
};

async function save(id: string, changes: Record<string, unknown> = {}) {
  const [status] = await server.json("PUT", `/api/preproduction/scripts/${id}`, { json: { ...script, ...changes } });
  expect(status, `${saveError}`).toBe(200);
}

const saveError =
  "ERROR: Falló el alta del guion. POR QUÉ: La grabación exige un guion válido. CÓMO: Revisá el PUT de /api/preproduction/scripts/:id.";
const blockError =
  "ERROR: La secuencia perdió texto o indicaciones. POR QUÉ: Se graban todas las aperturas y el cuerpo una sola vez. CÓMO: Revisá recordingBlocks en recording-session.ts.";
const progressError =
  "ERROR: El progreso no coincide con el guion. POR QUÉ: Los dispositivos tienen que retomar la misma frase. CÓMO: Revisá las transiciones en recording-session.ts y GET /api/preproduction.";
const conflictError =
  "ERROR: Se duplicó o se perdió un intento. POR QUÉ: Dos dispositivos pueden confirmar la misma versión. CÓMO: Revisá la escritura condicional de POST /api/recording/:id.";
const commandError =
  "ERROR: El servidor admitió un cambio inválido. POR QUÉ: Podría alterar una grabación ajena o inexistente. CÓMO: Revisá los permisos y la validación de /api/recording/:id.";
const editError =
  "ERROR: Las marcas no siguieron a la frase grabada. POR QUÉ: Editar el guion no debe descartar el resto de la sesión. CÓMO: Revisá carryRecording en recording-session.ts.";
const supportError =
  "ERROR: El apoyo quedó asociado a otra frase o se mezcló con las tomas de voz. POR QUÉ: Se usa solo como imagen. CÓMO: Revisá support-video en recording-session.ts.";
const linkError =
  "ERROR: La toma no coincide con la selección válida. POR QUÉ: Solo se pueden vincular originales visibles sin cambiarlos. CÓMO: Revisá recordingVideo y la acción video de POST /api/recording/:id.";
const transcriptLink =
  "ERROR: No se vinculó la toma de prueba. POR QUÉ: El cotejo quedaría vacío. CÓMO: Revisá POST /api/recording/:id con action video.";
const matchError =
  "ERROR: Las frases no coinciden con los tiempos de las tomas. POR QUÉ: Los bloques y las repeticiones dependen de la transcripción. CÓMO: Revisá matchSpeech en recording-takes.ts.";
const availabilityError =
  "ERROR: Una toma sin transcripción útil dio un resultado concluyente. POR QUÉ: No se puede afirmar que falte una frase. CÓMO: Revisá los estados de GET /api/recording/:id/takes.";
const suggestionError =
  "ERROR: El ajuste de lenguaje no respeta las evidencias. POR QUÉ: Las cifras y los datos requieren revisión humana. CÓMO: Revisá languageSuggestions en recording-takes.ts.";
const reviewError =
  "ERROR: La revisión no corresponde al recorrido de lectura. POR QUÉ: Cada apertura cambia lo que el público ya sabe. CÓMO: Revisá reviewForViewer en recording-review.ts.";
const termError =
  "ERROR: La señal del vocabulario perdió su ubicación o conservó datos privados. POR QUÉ: Solo corresponde guardar posiciones vigentes. CÓMO: Revisá reviewTerms en preproduction.ts.";

describe("recording blocks", () => {
  it("offers every recording opening, each shared line and only the selected closing with its real cues", async () => {
    const id = "20261221-100001";
    await save(id);

    const [status, view] = await server.json("GET", `/api/recording/${id}`);

    expect(
      status,
      "ERROR: no abre la grabación. POR QUÉ: un guion guardado debe poder abrirse en ambos dispositivos. CÓMO: revisá GET /api/recording/:id.",
    ).toBe(200);
    expect(view, `${blockError}`).toMatchObject({
      id,
      title: "Encontrá el archivo",
      wordsPerSecond: 2.4,
      files: [],
      currentBlock: "hook-1",
      completedBlocks: [],
      blocks: [
        { id: "hook-1", text: "¿Perdiste el <em>archivo</em>?" },
        { id: "hook-2", text: "Ayer perdí mi archivo." },
        { id: "hook-3", text: "¿Otra vez buscando el archivo?" },
        { id: "body-1", text: "Abrí el buscador.", shots: [{ plano: "pantalla", accion: "Tocá la lupa" }] },
        { id: "body-2", text: "Elegí la fecha de ayer." },
        { id: "closing", text: "¿Qué estabas buscando?" },
      ],
      supports: [{ id: "body-1", text: "Búsqueda por fecha" }],
    });
  });
  it("keeps an explicit break between displayed facts after saving a script", async () => {
    const id = "20261221-100041";
    const pantalla = "Martes: mandar la prueba para aprobar<br />Entrega: por confirmar";
    await save(id, {
      partes: [
        { texto: "Compará los dos renglones de la ficha.", pantalla },
        { texto: "Después seguí con el pedido.", pantalla: "<br/> <BR>" },
      ],
    });

    const [status, view] = await server.json<{ blocks: { text: string }[]; supports: { id: string; text: string }[] }>(
      "GET",
      `/api/recording/${id}`,
    );

    assert.strictEqual(
      status,
      200,
      "ERROR: Grabación no abrió el guion guardado. POR QUÉ: el apoyo debe poder recuperarse. " +
        "CÓMO: revisá GET /api/recording/:id en la ruta de Grabación.",
    );
    assert.deepEqual(
      view.supports,
      [{ id: "body-1", text: "Martes: mandar la prueba para aprobar<br>Entrega: por confirmar" }],
      "ERROR: el apoyo perdió un renglón o apareció vacío. POR QUÉ: la ficha distingue dos hechos. " +
        "CÓMO: revisá newScript en web/src/server/storage/preproduction.ts.",
    );
    assert.include(
      view.blocks.map((block) => block.text),
      "Compará los dos renglones de la ficha.",
      "ERROR: cambió el texto hablado al guardar el apoyo. POR QUÉ: Grabación usa la locución del guion. " +
        "CÓMO: revisá recordingView en web/src/server/storage/recording-session.ts.",
    );
  });

  it("does not invent spoken words when there is no closing", async () => {
    const id = "20261221-100002";
    await save(id, { variantes: [], cierre: "" });
    const [, view] = await server.json<{ blocks: { id: string }[] }>("GET", `/api/recording/${id}`);
    expect(
      view.blocks?.map((block) => block.id),
      `${blockError}`,
    ).toStrictEqual(["hook-1", "body-1", "body-2"]);
  });
});

interface View {
  version: number;
  currentBlock: string | null;
  completedBlocks: string[];
  retakes: Record<string, number>;
  readySupports: string[];
  videoIds: string[];
  updatedAt: string | null;
  state: string;
  error?: string;
}

const viewOf = async (id: string) => (await server.json<View>("GET", `/api/recording/${id}`))[1];
const change = (id: string, version: number, action: Record<string, unknown>) =>
  server.json<View>("POST", `/api/recording/${id}`, { json: { version, ...action } });

describe("shared recording progress", () => {
  it.each(["complete", "repeat"])("impide avanzar con %s en un guion que volvió a revisión", async (action) => {
    const id = action === "complete" ? "20261221-105045" : "20261221-105046";
    await save(id, { estado: "en revisión" });
    const first = await viewOf(id);
    const [status] = await change(id, first.version, { action, blockId: "hook-1" });
    const failure =
      "ERROR: grabar cambia un guion en revisión. POR QUÉ: la sesión puede seguir abierta en otra pantalla. CÓMO: validá el estado antes de avanzar o repetir.";
    expect(status, `${failure}`).toBe(409);
    expect(await viewOf(id), `${failure}`).toStrictEqual(first);
  });

  it("counts and links only supports present in the current script", () => {
    const current = newScript(script, "20261221-105501", null);
    current.recording = {
      currentBlock: "body-1",
      completedBlocks: [],
      retakes: {},
      readySupports: ["body-2"],
      supportVideos: { "body-2": "orphaned-clip" },
      videoIds: [],
      updatedAt: "2026-12-21T10:55:01Z",
    };

    const view = recordingView(current);
    expect(view.readySupports, `${supportError}`).toStrictEqual([]);
    expect(view.supportVideos, `${supportError}`).toStrictEqual({});
    expect(recordingSummary(current), `${progressError}`).toMatchObject({ pendingSupports: 1 });
    expect(recordingSummary(current), `${supportError}`).not.toHaveProperty("supportVideoIds");

    const saved = applyRecordingCommand(current, {
      action: "support",
      supportId: "body-1",
      ready: true,
      version: current.editado,
    });
    expect(saved.recording?.readySupports, `${supportError}`).toStrictEqual(["body-1"]);
    expect(saved.recording?.supportVideos, `${supportError}`).toStrictEqual({});
    expect(recordingSummary(saved), `${progressError}`).toMatchObject({ pendingSupports: 0 });
  });

  it("al mover dos ganchos de igual texto conserva qué toma se grabó y cuál falta", async () => {
    const id = "20261226-201030";
    const path = `/api/preproduction/scripts/${id}`;
    await save(id, { variantes: [{ dice: script.ganchos[0]!.dice, angulo: "Perfil" }] });
    const first = await viewOf(id);
    const [, next] = await change(id, first.version, { action: "complete", blockId: "hook-1" });
    expect(next.currentBlock, `${progressError}`).toBe("hook-2");
    const [, current] = await server.json<{ editado: number }>("GET", path);
    const [status] = await server.json("POST", path, {
      json: { editado_base: current.editado, moveOption: { group: "hook", from: 1, to: 0 } },
    });
    expect(status, `${progressError}`).toBe(200);
    expect(await viewOf(id), `${progressError}`).toMatchObject({ currentBlock: "hook-1", completedBlocks: ["hook-2"] });
  });

  it.each(["manual", "seleccionado"])(
    "restaura el progreso del cierre %s aunque falten otras tomas",
    async (scenario) => {
      const id = scenario === "manual" ? "20261226-201040" : "20261226-201041";
      const path = `/api/preproduction/scripts/${id}`;
      await save(id, {
        estado: scenario === "manual" ? "grabado" : "por grabar",
        cierres_extra: ["El cierre alternativo."],
      });
      let view = await viewOf(id);
      if (scenario === "seleccionado")
        view = (await change(id, view.version, { action: "select", blockId: "closing" }))[1];
      const move = async (version: number) => {
        const [status] = await server.json("POST", path, {
          json: { editado_base: version, moveOption: { group: "closing", from: 1, to: 0 } },
        });
        expect(status, `${progressError}`).toBe(200);
        return viewOf(id);
      };
      const promoted = await move(view.version);
      expect(promoted.state, `${progressError}`).toBe("por grabar");
      expect(promoted.completedBlocks, `${progressError}`).not.toContain("closing");
      const restored = await move(promoted.version);
      expect(restored, `${progressError}`).toMatchObject({
        state: view.state,
        currentBlock: view.currentBlock,
        completedBlocks: view.completedBlocks,
      });
    },
  );

  it("recupera las repeticiones y el estado grabado al deshacer el cambio de cierre", async () => {
    const id = "20261226-201039";
    const path = `/api/preproduction/scripts/${id}`;
    await save(id, { variantes: [], partes: [{ texto: "El ejemplo." }], cierres_extra: ["Otro cierre"] });
    let view = await viewOf(id);
    for (const [action, blockId] of [
      ["complete", "hook-1"],
      ["complete", "body-1"],
      ["repeat", "closing"],
      ["complete", "closing"],
    ]) {
      view = (await change(id, view.version, { action, blockId }))[1];
    }
    expect(view, `${editError}`).toMatchObject({ state: "grabado", retakes: { closing: 1 } });
    const reorder = async (version: number) => {
      await server.json("POST", path, {
        json: { editado_base: version, moveOption: { group: "closing", from: 1, to: 0 } },
      });
      return viewOf(id);
    };
    const another = await reorder(view.version);
    expect(another, `${editError}`).toMatchObject({ currentBlock: "closing", state: "por grabar" });
    expect(another.retakes, `${editError}`).toStrictEqual({});
    const restored = await reorder(another.version);
    expect(restored, `${editError}`).toMatchObject({
      state: "grabado",
      currentBlock: null,
      retakes: { closing: 1 },
    });
    const secondTake = await reorder(restored.version);
    const [, both] = await change(id, secondTake.version, { action: "complete", blockId: "closing" });
    expect(both.state, `${editError}`).toBe("grabado");
    await server.json("POST", path, { json: { editado_base: both.version, estado: "por grabar" } });
    const restarted = await reorder((await viewOf(id)).version);
    expect(restarted.completedBlocks, `${editError}`).toStrictEqual([]);
    expect(restarted.retakes, `${editError}`).toStrictEqual({ closing: 1 });
  });

  it("resumes on the phone, repeats one block and exposes the same counts to the scripts list", async () => {
    const id = "20261221-100003";
    await save(id);
    const first = await viewOf(id);
    const [status, afterFirst] = await change(id, first.version, { action: "complete", blockId: "hook-1" });
    expect(status, `${progressError}`).toBe(200);
    expect(afterFirst.currentBlock, `${progressError}`).toBe("hook-2");

    const [, repeated] = await change(id, afterFirst.version, { action: "repeat", blockId: "hook-2" });
    const [, prepared] = await change(id, repeated.version, { action: "support", supportId: "body-1", ready: true });
    const [phoneStatus, phone] = await server.json<View>("GET", `https://phone.test/api/recording/${id}`, {
      headers: { "x-phone-door": "test-door" },
    });

    expect(phoneStatus, `${progressError}`).toBe(200);
    expect(phone, `${progressError}`).toMatchObject({
      currentBlock: "hook-2",
      completedBlocks: ["hook-1"],
      retakes: { "hook-2": 1 },
      readySupports: ["body-1"],
      updatedAt: expect.stringMatching(/Z$/),
      version: prepared.version,
    });
    const [, list] = await server.json<{ guiones: { id: string; recording?: object }[] }>("GET", "/api/preproduction");
    expect(list.guiones.find((item) => item.id === id)?.recording, `${progressError}`).toStrictEqual({
      completed: 1,
      total: 6,
      currentBlock: "hook-2",
      pendingSupports: 0,
      videoIds: [],
      updatedAt: prepared.updatedAt,
    });
  });

  it("returns to skipped blocks, marks a finished script and reopens a completed block on demand", async () => {
    const id = "20261221-100004";
    await save(id, { variantes: [], partes: [{ texto: "Completá este paso." }] });
    const first = await viewOf(id);
    const [, jumped] = await change(id, first.version, { action: "select", blockId: "closing" });
    expect(jumped.currentBlock, `${progressError}`).toBe("closing");
    const [, closed] = await change(id, jumped.version, { action: "complete", blockId: "closing" });
    expect(closed.currentBlock, `${progressError}`).toBe("hook-1");
    const [, started] = await change(id, closed.version, { action: "complete", blockId: "hook-1" });
    const [, finished] = await change(id, started.version, { action: "complete", blockId: "body-1" });
    expect(finished, `${progressError}`).toMatchObject({ currentBlock: null, state: "grabado" });
    const [, stored] = await server.json("GET", `/api/preproduction/scripts/${id}`);
    expect(stored.estado, `${progressError}`).toBe("grabado");
    const [denied] = await server.json("POST", `/api/recording/${id}`, {
      headers: { "x-reloop-author": "claude" },
      json: { version: finished.version, action: "repeat", blockId: "body-1" },
    });
    expect(denied, `${progressError}`).toBe(409);
    const [, retake] = await change(id, finished.version, { action: "repeat", blockId: "body-1" });
    expect(retake, `${progressError}`).toMatchObject({
      currentBlock: "body-1",
      state: "por grabar",
      retakes: { "body-1": 1 },
    });
    expect([...retake.completedBlocks].sort(), `${progressError}`).toStrictEqual(["closing", "hook-1"]);
  });

  it.each(["PUT", "POST"] as const)("al corregir con %s una toma terminada vuelve a revisión", async (method) => {
    const id = method === "PUT" ? "20261229-142301" : "20261229-142302";
    await save(id, { variantes: [], partes: [{ texto: "Antes." }] });
    let view = await viewOf(id);
    for (const blockId of ["hook-1", "body-1", "closing"]) {
      [, view] = await change(id, view.version, { action: "complete", blockId });
    }
    expect(view.state, `${progressError}`).toBe("grabado");
    const json =
      method === "PUT"
        ? { titulo: script.titulo, ganchos: script.ganchos, partes: [{ texto: "Ahora." }], cierre: script.cierre }
        : { partes: ["Ahora."] };
    const [status, updated] = await server.json(method, `/api/preproduction/scripts/${id}`, {
      headers: { "x-reloop-author": "claude" },
      json,
    });
    expect([status, updated], `${progressError}`).toMatchObject([
      200,
      { estado: "en revisión", partes: [{ texto: "Ahora." }] },
    ]);
  });

  it("rejects stale and simultaneous edits instead of counting a take twice", async () => {
    const id = "20261221-100005";
    await save(id);
    const first = await viewOf(id);
    const action = { action: "repeat", blockId: "hook-1" };
    const answers = await Promise.all([change(id, first.version, action), change(id, first.version, action)]);
    expect(answers.map(([status]) => status).sort(), `${conflictError}`).toStrictEqual([200, 409]);
    expect((await viewOf(id)).retakes, `${conflictError}`).toStrictEqual({ "hook-1": 1 });
  });

  it("requires an explicit retake before reopening a completed block", async () => {
    const id = "20261221-100028";
    await save(id, { estado: "grabado" });
    const recorded = await viewOf(id);
    const [status] = await change(id, recorded.version, { action: "select", blockId: "body-1" });
    const error =
      "ERROR: Un bloque figura como grabado y pendiente a la vez. POR QUÉ: Permite avanzar con la barra completa. CÓMO: Verificá select y repeat en recording-session.ts.";
    expect(status, `${error}`).toBe(400);
    expect(await viewOf(id), `${error}`).toStrictEqual(recorded);
  });

  it.each([
    { action: "select", blockId: "body-88" },
    { action: "complete", blockId: "hook-3" },
    { action: "repeat", blockId: "__proto__" },
    { action: "support", supportId: "body-2", ready: true },
    { action: "support", supportId: "body-1", ready: "true" },
    { action: "complete", blockId: "hook-1", version: null },
    { action: "replace", completedBlocks: ["hook-1"] },
  ])("refuses invalid commands without touching the script, %j", async (invalid) => {
    const id = "20261221-100006";
    await save(id);
    const first = await viewOf(id);
    const [status] = await change(id, first.version, invalid);
    expect(status, `${commandError}`).toBe(400);
    expect(await viewOf(id), `${commandError}`).toStrictEqual(first);
  });

  it("only reads active scripts from the owner or the phone door", async () => {
    const id = "20261221-100007";
    await save(id);
    expect((await server.request("GET", `https://phone.test/api/recording/${id}`)).status, `${commandError}`).toBe(403);
    await server.request("DELETE", `/api/preproduction/scripts/${id}`);
    expect((await server.request("GET", `/api/recording/${id}`)).status, `${commandError}`).toBe(404);
    expect((await change(id, 1, { action: "repeat", blockId: "hook-1" }))[0], `${commandError}`).toBe(404);
  });
});

describe("editing an ongoing recording", () => {
  it("keeps a script marked as recorded when preparing a support", async () => {
    const id = "20261221-100022";
    await save(id, { estado: "grabado" });
    const view = await viewOf(id);
    expect(view.currentBlock, `${editError}`).toBeNull();
    expect(view.completedBlocks, `${editError}`).toHaveLength(6);
    const [, next] = await change(id, view.version, { action: "support", supportId: "body-1", ready: true });
    expect(next, `${editError}`).toMatchObject({
      currentBlock: null,
      completedBlocks: view.completedBlocks,
      state: "grabado",
    });
  });

  it("finishes the recording when the only outstanding line is removed", async () => {
    const id = "20261221-100023";
    await save(id, { variantes: [], partes: [{ texto: "Una sola frase." }] });
    const [, started] = await change(id, (await viewOf(id)).version, { action: "complete", blockId: "hook-1" });
    await change(id, started.version, { action: "complete", blockId: "body-1" });
    await server.json("POST", `/api/preproduction/scripts/${id}`, { json: { cierre: "" } });
    expect(await viewOf(id), `${editError}`).toMatchObject({
      state: "grabado",
      currentBlock: null,
      completedBlocks: ["hook-1", "body-1"],
    });
  });

  it("keeps completed words in their new position, never the slot that received another line", async () => {
    const id = "20261221-100008";
    await save(id);
    const first = await viewOf(id);
    const [, started] = await change(id, first.version, { action: "complete", blockId: "hook-1" });
    const [, focused] = await change(id, started.version, { action: "select", blockId: "body-1" });
    const [, repeated] = await change(id, focused.version, { action: "repeat", blockId: "body-1" });
    const [, completed] = await change(id, repeated.version, { action: "complete", blockId: "body-1" });
    await change(id, completed.version, { action: "support", supportId: "body-1", ready: true });

    await save(id, {
      ganchos: [{ dice: "Abrí el archivo." }],
      partes: [script.partes[1], script.partes[0]],
      recording: { completedBlocks: ["hook-1", "hook-2"], videoIds: ["no-confiable"] },
    });
    expect(await viewOf(id), `${editError}`).toMatchObject({
      currentBlock: "body-1",
      completedBlocks: ["body-2"],
      retakes: { "body-2": 1 },
      readySupports: ["body-2"],
      videoIds: [],
    });
  });

  it("reopens only the edited line when a finished script changes from the editor", async () => {
    const id = "20261221-100009";
    await save(id, { variantes: [], partes: [{ texto: "Una sola frase." }], cierre: "" });
    const first = await viewOf(id);
    const [, started] = await change(id, first.version, { action: "complete", blockId: "hook-1" });
    const [, done] = await change(id, started.version, { action: "complete", blockId: "body-1" });

    await server.json("POST", `/api/preproduction/scripts/${id}`, {
      json: { partes: ["Otra frase."], editado_base: done.version },
    });
    expect(await viewOf(id), `${editError}`).toMatchObject({
      state: "por grabar",
      currentBlock: "body-1",
      completedBlocks: ["hook-1"],
    });
  });

  it("honors the old manual status buttons without inventing a recording session on untouched scripts", async () => {
    const id = "20261221-100010";
    await save(id);
    await change(id, (await viewOf(id)).version, { action: "complete", blockId: "hook-1" });
    await server.json("POST", `/api/preproduction/scripts/${id}`, { json: { estado: "grabado" } });
    expect((await viewOf(id)).currentBlock, `${editError}`).toBeNull();
    await server.json("POST", `/api/preproduction/scripts/${id}`, { json: { estado: "por grabar" } });
    expect(await viewOf(id), `${editError}`).toMatchObject({ currentBlock: "hook-1", completedBlocks: [] });
  });
});

describe("linking uploaded videos", () => {
  it("links a supporting video to its cue, separately from voice, and follows it when the lines move", async () => {
    const id = "20261221-100025";
    await save(id);
    const videoId = await addVideo(server, {
      tx: { status: "done", segments: [{ s: 4, e: 6, t: "Abrí el buscador." }] },
    });
    const initial = await viewOf(id);
    const link = { action: "support-video", supportId: "body-1", videoId };
    const [status, ready] = await change(id, initial.version, link);
    expect(status, `${supportError}`).toBe(200);
    expect(ready, `${supportError}`).toMatchObject({
      supportVideos: { "body-1": videoId },
      readySupports: ["body-1"],
      videoIds: [],
    });
    const [, list] = await server.json<{ guiones: { id: string; recording?: object }[] }>("GET", "/api/preproduction");
    expect(list.guiones.find((item) => item.id === id)?.recording, `${supportError}`).toMatchObject({
      pendingSupports: 0,
      supportVideoIds: [videoId],
      videoIds: [],
    });
    expect((await takesOf(id)).videos, `${supportError}`).toStrictEqual([]);
    await save(id, { partes: [script.partes[1], script.partes[0]] });
    const moved = await viewOf(id);
    expect(moved, `${supportError}`).toMatchObject({ supportVideos: { "body-2": videoId }, readySupports: ["body-2"] });
    const [, cleared] = await change(id, moved.version, { ...link, supportId: "body-2", videoId: null });
    expect(cleared, `${supportError}`).toMatchObject({ supportVideos: {}, readySupports: [] });
    expect(await (await server.bucket.get(`v/${videoId}`))?.text(), `${supportError}`).toBe("not really a video");
  });

  it("refuses missing supports and videos outside the active library", async () => {
    const id = "20261221-100026";
    await save(id);
    const first = await viewOf(id);
    const trashed = await addVideo(server, { trashedAt: "2026-01-01T00:00:00Z" });
    const command = { action: "support-video", supportId: "body-1", videoId: trashed };
    expect((await change(id, first.version, command))[0], `${supportError}`).toBe(404);
    expect((await change(id, first.version, { ...command, videoId: "incorrecto!" }))[0], `${supportError}`).toBe(400);
    expect(
      (await change(id, first.version, { ...command, supportId: "body-9", videoId: null }))[0],
      `${supportError}`,
    ).toBe(400);
    expect(await viewOf(id), `${supportError}`).toStrictEqual(first);
  });

  it("links and unlinks without editing the media, transcript or spoken blocks", async () => {
    const id = "20261221-100011";
    await save(id);
    const videoId = await addVideo(server, {
      tx: { status: "done", segments: [{ s: 4, e: 6, t: "Abrí el buscador." }] },
    });
    const before = await (await server.bucket.get(`m/${videoId}.json`))?.text();

    const first = await viewOf(id);
    const [status, linked] = await change(id, first.version, { action: "video", videoId, linked: true });
    expect(status, `${linkError}`).toBe(200);
    const [, duplicate] = await change(id, linked.version, { action: "video", videoId, linked: true });
    expect(duplicate, `${linkError}`).toMatchObject({
      videoIds: [videoId],
      completedBlocks: [],
      currentBlock: "hook-1",
    });
    const [, list] = await server.json<{ guiones: { id: string; recording?: { videoIds: string[] } }[] }>(
      "GET",
      "/api/preproduction",
    );
    expect(list.guiones.find((item) => item.id === id)?.recording?.videoIds, `${linkError}`).toStrictEqual([videoId]);
    const [, removed] = await change(id, duplicate.version, { action: "video", videoId, linked: false });
    expect(removed.videoIds, `${linkError}`).toStrictEqual([]);
    expect(await (await server.bucket.get(`m/${videoId}.json`))?.text(), `${linkError}`).toBe(before);
    expect(await (await server.bucket.get(`v/${videoId}`))?.text(), `${linkError}`).toBe("not really a video");
  });

  it("refuses deleted, unknown and malformed video ids", async () => {
    const id = "20261221-100012";
    await save(id);
    const videoId = await addVideo(server, { trashedAt: "2026-01-01T00:00:00Z" });
    const first = await viewOf(id);
    const link = (value: string) => change(id, first.version, { action: "video", videoId: value, linked: true });
    expect((await link(videoId))[0], `${linkError}`).toBe(404);
    expect((await link("aa44bb55cc"))[0], `${linkError}`).toBe(404);
    expect((await link("../../mal"))[0], `${linkError}`).toBe(400);
    expect(await viewOf(id), `${linkError}`).toStrictEqual(first);
  });

  it("will not link an unfinished upload or a hidden working file with video metadata", async () => {
    const id = "20261221-100031";
    await save(id);
    const first = await viewOf(id);
    const [, pending] = await server.json<{ vid: string }>("POST", "/api/upload/start", {
      json: { title: "Subida en curso", type: "video/webm" },
    });
    const link = { action: "video", videoId: pending.vid, linked: true };
    const error =
      "ERROR: se vinculó un archivo fuera de la biblioteca. POR QUÉ: una subida incompleta o una placa interna no son tomas. CÓMO: verificá v/<id> además de los metadatos en routes/recording.ts.";
    const [unfinished] = await change(id, first.version, link);
    await server.bucket.put(`v/${pending.vid}`, "captura de trabajo", { customMetadata: { hidden: "1" } });
    const [hidden] = await change(id, first.version, link);
    expect([unfinished, hidden], `${error}`).toStrictEqual([404, 404]);
    expect(await viewOf(id), `${linkError}`).toStrictEqual(first);
  });
});

interface Coverage {
  videos: { id: string; transcript: string; width: number | null; height: number | null }[];
  blocks: { id: string; status: string; takes: { start: number; end: number; spoken: string; videoId: string }[] }[];
  suggestions: unknown[];
}

async function attach(id: string, metadata: Record<string, unknown>) {
  const videoId = await addVideo(server, metadata);
  const [status] = await change(id, (await viewOf(id)).version, { action: "video", videoId, linked: true });
  expect(status, `${transcriptLink}`).toBe(200);
  return videoId;
}

const takesOf = async (id: string) => (await server.json<Coverage>("GET", `/api/recording/${id}/takes`))[1];

describe("matching uploaded takes against the active script", () => {
  it("numbers the recordings by time, even when the later take is the closer match", async () => {
    const id = "20261221-100030";
    await save(id, { variantes: [], partes: [{ texto: "Elegí el archivo de ayer." }], cierre: "" });
    await attach(id, {
      tx: {
        status: "done",
        segments: [
          { s: 0, e: 1, t: "Elegí el archivo de hoy." },
          { s: 1.1, e: 2, t: "Elegí el archivo de ayer." },
        ],
      },
    });
    const covered = await takesOf(id);
    expect(
      covered.blocks[1]?.takes.map((take) => take.start),
      `${matchError}`,
    ).toStrictEqual([0, 1.1]);
  });

  it("assigns separate recordings of one repeated line to successive blocks before counting retakes", async () => {
    const id = "20261221-100027";
    const text = "Volvé a la lista.";
    await save(id, {
      variantes: [],
      partes: [{ texto: text }, { texto: "Elegí la carpeta." }, { texto: text }],
      cierre: "",
    });
    await attach(id, {
      tx: {
        status: "done",
        segments: [
          { s: 0, e: 1, t: text },
          { s: 2, e: 3, t: "Elegí la carpeta." },
          { s: 4, e: 5, t: text },
        ],
      },
    });
    const covered = await takesOf(id);
    expect(
      covered.blocks.map((block) => block.takes.map((take) => take.start)),
      `${matchError}`,
    ).toStrictEqual([[], [0], [2], [4]]);
  });

  it("keeps a preceding negation across transcript chunks only within continuous speech", async () => {
    const id = "20261221-100098";
    const line = "Tenés que guardar el archivo.";
    await save(id, { variantes: [], partes: [{ texto: line }], cierre: "" });
    await attach(id, {
      tx: {
        status: "done",
        segments: [
          { s: 1, e: 3, t: "Quiero que prestes mucha atención porque en este caso en particular no" },
          { s: 3.1, e: 5, t: line },
          { s: 6, e: 7, t: "No" },
          { s: 8, e: 10, t: line },
        ],
      },
    });
    const covered = await takesOf(id);
    expect(covered.blocks[1]?.takes, `${matchError}`).toMatchObject([
      { start: 1, end: 5, difference: { scripted: "", spoken: "no" } },
      { start: 8, end: 10, difference: null },
    ]);
  });

  it("distinguishes a negation before a matching sentence and does not turn a decimal into an integer", async () => {
    const id = "20261221-100028";
    await save(id, {
      variantes: [],
      partes: [{ texto: "Tenés que guardar el archivo." }, { texto: "El peso es 1,5 kilos." }],
      cierre: "",
    });
    await attach(id, {
      tx: {
        status: "done",
        segments: [
          { s: 0, e: 1, t: "No tenés que guardar el archivo." },
          { s: 2, e: 3, t: "El peso es 15 kilos." },
        ],
      },
    });
    const covered = await takesOf(id);
    expect(covered.blocks[1], `${matchError}`).toMatchObject({
      status: "different",
      takes: [{ spoken: "No tenés que guardar el archivo.", difference: { scripted: "", spoken: "No" } }],
    });
    expect(covered.blocks[2], `${matchError}`).toMatchObject({
      status: "different",
      takes: [{ difference: { scripted: "1,5", spoken: "15" } }],
    });
    expect(covered.suggestions, `${matchError}`).toStrictEqual([]);
  });

  it("finds repetitions, gaps and changed speech across phrase boundaries without marking anything as recorded", async () => {
    const id = "20261221-100013";
    await save(id, { partes: [{ texto: "Elegí la fecha de ayer." }, { texto: "La carpeta está a la izquierda." }] });
    const videoId = await attach(id, {
      w: 1080,
      h: 1920,
      tx: {
        status: "done",
        segments: [
          { s: 0, e: 0.9, t: "Toma uno" },
          { s: 1, e: 1.8, t: "Perdiste el" },
          { s: 1.8, e: 2, t: "archivo." },
          { s: 3, e: 4.5, t: "Elegí la fecha de hoy." },
          { s: 5, e: 6.5, t: "Elegí la fecha de hoy." },
          { s: 7, e: 9, t: "¿Qué estabas buscando?" },
        ],
      },
    });
    const secondId = await attach(id, {
      tx: { status: "done", segments: [{ s: 2, e: 4, t: "Ayer perdí mi archivo." }] },
    });

    const coverage = await takesOf(id);

    expect(coverage.videos, `${matchError}`).toMatchObject([
      { id: videoId, transcript: "ready", width: 1080, height: 1920 },
      { id: secondId, transcript: "ready" },
    ]);
    expect(coverage.blocks, `${matchError}`).toMatchObject([
      { id: "hook-1", status: "matched", takes: [{ videoId, start: 1, end: 2 }] },
      { id: "hook-2", status: "matched", takes: [{ videoId: secondId, start: 2, end: 4 }] },
      { id: "hook-3", status: "missing", takes: [] },
      {
        id: "body-1",
        status: "different",
        takes: [
          {
            videoId,
            start: 3,
            end: 4.5,
            spoken: "Elegí la fecha de hoy.",
            difference: { scripted: "ayer", spoken: "hoy" },
          },
          { videoId, start: 5, end: 6.5, spoken: "Elegí la fecha de hoy." },
        ],
      },
      { id: "body-2", status: "missing", takes: [] },
      { id: "closing", status: "matched", takes: [{ videoId, start: 7, end: 9 }] },
    ]);
    expect((await viewOf(id)).completedBlocks, `${matchError}`).toStrictEqual([]);
  });

  it("does not assign the same words to two similar openings or join separate takes across a long silence", async () => {
    const id = "20261221-100014";
    await save(id, {
      ganchos: [{ dice: "Cómo encuentro mi archivo de ayer" }],
      variantes: [{ dice: "Cómo encuentro tu archivo de ayer" }],
      partes: [{ texto: "Busco fotos por fecha" }],
      cierre: "",
    });
    await attach(id, {
      tx: {
        status: "done",
        segments: [
          { s: 0, e: 3, t: "Cómo encuentro tu archivo de ayer" },
          { s: 5, e: 6, t: "Busco fotos" },
          { s: 11, e: 12, t: "por fecha" },
        ],
      },
    });

    expect(
      (await takesOf(id)).blocks?.map((block) => block.status),
      `${matchError}`,
    ).toStrictEqual(["missing", "matched", "missing"]);
  });

  it("shows uncertain coverage while some selected videos await a transcript, and excludes trashed footage", async () => {
    const id = "20261221-100015";
    await save(id);
    const ready = await attach(id, { tx: { status: "done", segments: [{ s: 0, e: 2, t: "Abrí el buscador." }] } });
    const missing = await attach(id, {});
    const working = await attach(id, { tx: { status: "working" } });
    const failed = await attach(id, { tx: { status: "error", error: "detalle privado" } });

    const mixed = await takesOf(id);
    expect(mixed.videos, `${availabilityError}`).toMatchObject([
      { id: ready, transcript: "ready" },
      { id: missing, transcript: "missing" },
      { id: working, transcript: "working" },
      { id: failed, transcript: "error" },
    ]);
    expect(
      mixed.blocks.map((block) => block.status),
      `${availabilityError}`,
    ).toStrictEqual(["unknown", "unknown", "unknown", "matched", "unknown", "unknown"]);
    expect(JSON.stringify(mixed), `${availabilityError}`).not.toContain("detalle privado");
    await server.json("POST", "/api/videos/bulk", { json: { action: "delete", vids: [ready] } });
    const after = await takesOf(id);
    expect(after.videos[0], `${availabilityError}`).toMatchObject({ id: ready, transcript: "unavailable" });
    expect(
      after.blocks.every((block) => block.status === "unknown" && !block.takes.length),
      `${availabilityError}`,
    ).toBe(true);
  });
});

describe("language evidence", () => {
  it("keeps weekdays, amounts written as words and names out of language preferences", async () => {
    const id = "20261221-100029";
    await save(id, {
      variantes: [],
      cierre: "",
      partes: [
        { texto: "Llega el lunes por correo." },
        { texto: "Vas a pagar diez pesos." },
        { texto: "Le toca a Julia llamar." },
        { texto: "Juan tiene que llamar hoy." },
        { texto: "¿José recibe la carta?" },
      ],
    });
    const spoken = [
      "Llega el martes por correo.",
      "Vas a pagar cien pesos.",
      "Le toca a Juan llamar.",
      "Pedro tiene que llamar hoy.",
      "¿Noé recibe la carta?",
    ];
    await attach(id, {
      tx: {
        status: "done",
        segments: [...spoken, ...spoken].map((text, index) => ({
          s: 2 * index,
          e: 2 * index + 1,
          t: text,
        })),
      },
    });
    const evidence = await takesOf(id);
    expect(
      evidence.blocks.slice(1).every((block) => block.status === "different"),
      `${suggestionError}`,
    ).toBe(true);
    expect(
      evidence.blocks[4]?.takes,
      "ERROR: Faltan los nombres en las tomas. POR QUÉ: Se revisan como diferencias de contenido. CÓMO: Comprobá differenceOf en recording-takes.ts.",
    ).toMatchObject(Array.from({ length: 2 }, () => ({ difference: { scripted: "Juan", spoken: "Pedro" } })));
    expect(evidence.suggestions, `${suggestionError}`).toStrictEqual([]);
  });

  it("suggests a repeated change with a real example, without turning a single variant or a different amount into a rule", async () => {
    const id = "20261221-100016";
    await save(id, {
      ganchos: [{ dice: "¿Querés ahorrar tiempo?" }],
      variantes: [],
      cierre: "",
      partes: [
        { texto: "Seleccioná el archivo en la lista." },
        { texto: "Vas a pagar 150 pesos." },
        { texto: "Después abrí esa carpeta." },
      ],
    });
    const videoId = await attach(id, {
      tx: {
        status: "done",
        segments: [
          { s: 1, e: 2, t: "Elegí el archivo en la lista." },
          { s: 3, e: 4, t: "Elegí el archivo en la lista." },
          { s: 5, e: 6, t: "Vas a pagar 450 pesos." },
          { s: 7, e: 8, t: "Vas a pagar 450 pesos." },
          { s: 9, e: 10, t: "Después buscá esa carpeta." },
        ],
      },
    });
    const previous = await viewOf(id);

    const evidence = await takesOf(id);

    expect(evidence.suggestions, `${suggestionError}`).toStrictEqual([
      { blockId: "body-1", scripted: "Seleccioná", spoken: "Elegí", count: 2, videoId, start: 1 },
    ]);
    expect(await viewOf(id), `${suggestionError}`).toStrictEqual(previous);
    expect(evidence.blocks[2]?.status, `${suggestionError}`).toBe("different");
    expect(evidence.blocks[3]?.status, `${suggestionError}`).toBe("different");
  });

  it("requires independent takes for repeated words, not two matches inside the same phrase", async () => {
    const id = "20261221-100017";
    await save(id, {
      ganchos: [{ dice: "¿Querés ahorrar tiempo?" }],
      variantes: [],
      cierre: "",
      partes: [{ texto: "Seleccioná el archivo" }],
    });
    await attach(id, { tx: { status: "done", segments: [{ s: 1, e: 3, t: "Elegí el archivo, elegí el archivo." }] } });
    expect((await takesOf(id)).suggestions, `${suggestionError}`).toStrictEqual([]);
  });
});

interface ReviewFinding {
  blockId: string;
  code: string;
  openingIds: string[];
  message: string;
}
const reviewOf = async (id: string) =>
  (await server.json<{ review: ReviewFinding[] }>("GET", `/api/recording/${id}`))[1].review;

describe("viewer review before recording", () => {
  it("spots plural references and preserves words with a final accent", async () => {
    const id = "20261221-100027";
    await save(id, {
      ganchos: [{ dice: "Pensá en la canción." }],
      variantes: [],
      partes: [{ texto: "Esos archivos y ese menú te ayudan a elegir esa canción." }],
      cierre: "",
      pedido: { tipo: "ninguno" },
    });
    const error =
      "ERROR: La revisión perdió una referencia o cortó un acento. POR QUÉ: El lector necesita ubicar la frase exacta. CÓMO: Verificá las palabras en plural y con tilde en la última letra.";
    expect(
      (await reviewOf(id)).map((finding) => finding.message),
      `${error}`,
    ).toStrictEqual([
      "¿A qué te referís con «Esos archivos»? Aclará de qué hablás antes de seguir.",
      "¿A qué te referís con «ese menú»? Aclará de qué hablás antes de seguir.",
    ]);
  });

  it("keeps a factual gap and a promised resource separate from the spoken words", async () => {
    const id = "20261221-100024";
    await save(id, {
      falta: "Confirmá la fecha de apertura.",
      pedido: { tipo: "comenta", palabra: "GUIA", que: "La guía de archivos" },
      cierre: "Comentá GUIA y te la mando.",
    });
    expect(await viewOf(id), `${reviewError}`).toMatchObject({
      missingInformation: "Confirmá la fecha de apertura.",
      promisedResource: "La guía de archivos",
    });
  });

  it("checks a reference after each possible opening independently and identifies the words to explain", async () => {
    const id = "20261221-100018";
    await save(id, {
      ganchos: [{ dice: "Anotá las consultas en una carpeta." }],
      variantes: [{ dice: "¿Qué consultas te hicieron?" }],
      partes: [{ texto: "Abrí esa carpeta y buscá el <em>CRM</em>." }],
      cierre: "Comentá para recibir la guía.",
      pedido: { tipo: "comenta", palabra: "GUÍA", que: "La guía" },
    });
    const review = await reviewOf(id);
    expect(review, `${reviewError}`).toContainEqual({
      code: "reference",
      blockId: "body-1",
      openingIds: ["hook-2"],
      message: "¿A qué te referís con «esa carpeta»? Aclará de qué hablás antes de seguir.",
    });
    expect(review, `${reviewError}`).toContainEqual({
      code: "term",
      blockId: "body-1",
      openingIds: ["hook-1", "hook-2"],
      message: "¿Tu público conoce «CRM»? Si hace falta, explicalo con un ejemplo.",
    });
  });

  it.each([
    [{ tipo: "pregunta" }, "Guardalo.", "Cerrá con la pregunta que querés que respondan."],
    [
      { tipo: "comenta", palabra: "TURNO", que: "El enlace" },
      "Comentá abajo.",
      "En el cierre pedí que comenten «TURNO».",
    ],
    [{ tipo: "enlace" }, "", "Falta el cierre. Indicá dónde está el enlace."],
    [{ tipo: "guardar" }, "Probalo mañana.", "Recordá qué conviene guardar y cuándo usarlo."],
  ] as const)("checks the selected closing against the request, %j", async (pedido, cierre, message) => {
    const id = "20261221-100019";
    await save(id, { pedido, cierre });
    expect(await reviewOf(id), `${reviewError}`).toContainEqual({
      code: "closing",
      blockId: "closing",
      openingIds: ["hook-1", "hook-2", "hook-3"],
      message,
    });
  });

  it("accepts a term explained first, the absence of a request and a self-contained reference", async () => {
    const id = "20261221-100020";
    await save(id, {
      ganchos: [{ dice: "Abrí una carpeta." }],
      variantes: [],
      partes: [{ texto: "En esa carpeta guardo ejemplos de inteligencia artificial (IA)." }],
      cierre: "",
      pedido: { tipo: "ninguno" },
    });
    expect(await reviewOf(id), `${reviewError}`).toStrictEqual([]);
  });

  it("stores only locations for local vocabulary and drops obsolete findings when the words change", async () => {
    const id = "20261221-100021";
    await save(id, {
      ganchos: [{ dice: "¿Querés vender mejor?" }],
      variantes: [],
      partes: [{ texto: "Usá una red neuronal para clasificar las imágenes." }],
      reviewTerms: [{ blockId: "body-1", opening: 1, offset: 2, length: 2, privateData: "no guardar" }],
      cierre: "",
      pedido: { tipo: "ninguno" },
    });
    expect(await reviewOf(id), `${termError}`).toStrictEqual([
      {
        code: "term",
        blockId: "body-1",
        openingIds: ["hook-1"],
        message: "Explicá «red neuronal» antes de nombrarlo.",
      },
    ]);
    const [, stored] = await server.json("GET", `/api/preproduction/scripts/${id}`);
    expect(stored.reviewTerms, `${termError}`).toStrictEqual([{ blockId: "body-1", opening: 1, offset: 2, length: 2 }]);
    await save(id, {
      ganchos: [{ dice: "¿Querés vender mejor?" }],
      variantes: [],
      partes: [{ texto: "Usá una red neuronal para ordenar las imágenes." }],
      reviewTerms: stored.reviewTerms,
      cierre: "",
      pedido: { tipo: "ninguno" },
    });
    expect(await reviewOf(id), `${termError}`).toContainEqual(
      expect.objectContaining({ code: "term", blockId: "body-1" }),
    );
    await server.json("POST", `/api/preproduction/scripts/${id}`, {
      json: { partes: ["Usá otro criterio para ordenar las imágenes."] },
    });
    expect(await reviewOf(id), `${termError}`).toStrictEqual([]);
  });
});
