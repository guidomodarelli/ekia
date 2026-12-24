/**
 * «Para grabar» and «Recursos para compartir» of the open script, in its tabs, mounted for real in jsdom against a server that answers
 * like Reloop: a script saved before them opens without an error, the plan is corrected in place and saves with the
 * version it had, the resources show only when the video promises something (with the warning while no file is there),
 * files are seen, downloaded, uploaded and removed, and the message and the question are copied. No mocks.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { ApiFailure } from "../../web/src/server/http.ts";
import { recordingPlanOf } from "../../web/src/server/storage/recording-plan.ts";
import { resourcesOf } from "../../web/src/server/storage/script-resources.ts";
import { MAX_KEYWORD_LENGTH, MAX_WHAT_IS_SENT_LENGTH, requestOf } from "../../web/src/server/storage/preproduction.ts";
import {
  MAX_FOLLOW_UP_QUESTION_LENGTH,
  MAX_RECORDING_ITEM_LENGTH,
  MAX_RECORDING_REASON_LENGTH,
  MAX_SHARE_MESSAGE_LENGTH,
} from "../../web/src/server/storage/recording-limits.ts";
import { notify } from "../../web/src/ui/toaster.tsx";
import { startFakeReloop, type FakeAnswer, type FakeReloop, type FakeRequest, type FakeRoutes } from "./fake-reloop.ts";
import { createFakeJobs } from "./production/fake-jobs.ts";

const SCRIPT_ID = "20261208-100000";
const FILE_ID = "a".repeat(32);
const OTHER_FILE_ID = "b".repeat(32);

const OLD_SCRIPT = {
  id: SCRIPT_ID,
  titulo: "Un guion de antes",
  idea: "Idea",
  ganchos: [{ dice: "Primer gancho del guion." }],
  elegido: 0,
  variantes: [{ dice: "Segundo gancho." }],
  partes: [{ texto: "Una línea." }],
  cierre: "¿Y vos?",
  segundos: 30,
  estado: "por grabar",
  editado: 100,
};

const GUIDE_FILE = { id: FILE_ID, nombre: "guia.pdf", tipo: "application/pdf", bytes: 340 * 1024 };
const PICTURE_FILE = { id: OTHER_FILE_ID, nombre: "plantilla.png", tipo: "image/png", bytes: 1200 };

const PLANNED_SCRIPT = {
  ...OLD_SCRIPT,
  para_grabar: { gancho: 2, porque: "Es el más directo.", preparar: ["Camisa lisa"], orden: ["Primero el cierre"] },
};

const PROMISING_SCRIPT = {
  ...OLD_SCRIPT,
  pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" },
};

const SHARING_SCRIPT = {
  ...PROMISING_SCRIPT,
  recursos: { archivos: [GUIDE_FILE], mensaje: "Acá está la guía.", pregunta: "¿Qué te pareció?" },
};

let copied: string[] = [];
/** Claude's queue: what the page asked for. */
let jobs = createFakeJobs();
let reloop: FakeReloop;
let routes: FakeRoutes;
let served: object;

function baseRoutes(): FakeRoutes {
  return {
    "GET /api/videos": { status: 200, body: [] },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/scale": { status: 200, body: [] },
    "GET /api/stories": { status: 200, body: { stories: [] } },
    "GET /api/preproduction": { status: 200, body: { guiones: [], ritmo: { valor: 2 }, ritmoPorDefecto: 2.7 } },
    [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: () => ({ status: 200, body: served }),
    [`POST /api/preproduction/scripts/${SCRIPT_ID}`]: (request) => {
      const change = request.json as Record<string, unknown>;
      try {
        // Reloop's own check of the texts
        recordingPlanOf(change.para_grabar, undefined);
        resourcesOf(change.recursos, undefined);
        requestOf(change.pedido, undefined);
      } catch (caught) {
        if (!(caught instanceof ApiFailure)) throw caught;
        return { status: caught.status, body: caught.body };
      }
      served = { ...served, ...change, editado: Number((served as { editado: number }).editado) + 1 };
      return { status: 200, body: served };
    },
  };
}

function openScript(script: object) {
  served = script;
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [`/preproduction#/g/${SCRIPT_ID}`] }),
  });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
  return router;
}

/** Selects the tab with the recording plan or the resources. */
async function openPanel(name: "Para grabar" | "Para compartir"): Promise<void> {
  const label = new RegExp(`^${name}`);
  fireEvent.mouseDown(await screen.findByRole("tab", { name: label }), { button: 0 });
  await screen.findByRole("tab", { name: label, selected: true });
}

/** Shows the extra hooks, folded under the first. */
async function unfoldHooks(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: /^Otros? (\d )?ganchos?$/ }));
}

const savesOf = (): Record<string, unknown>[] =>
  reloop.requests
    .filter((request) => request.method === "POST" && request.path === `/api/preproduction/scripts/${SCRIPT_ID}`)
    .map((request) => request.json as Record<string, unknown>);

function userWithClipboard() {
  const user = userEvent.setup();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  return user;
}

/** The next saves of the script answer 500 (`failures` of them), then go back to answering like Reloop. */
function failNextSaves(failures: number): void {
  let failed = 0;
  const answerOk = routes[`POST /api/preproduction/scripts/${SCRIPT_ID}`] as (request: FakeRequest) => FakeAnswer;
  routes[`POST /api/preproduction/scripts/${SCRIPT_ID}`] = (request) =>
    failed++ < failures ? { status: 500, body: { error: "R2 no respondió" } } : answerOk(request);
}

/**
 * Holds every save of the script until the test settles it (`settle(index, "ok" | "fail")`): what the page does while a
 * save is on its way and another change is waiting behind it. `answered` counts the saves that came in.
 */
function holdSaves(): { answered: () => number; settle: (index: number, outcome: "ok" | "fail") => void } {
  const waiting: ((outcome: "ok" | "fail") => void)[] = [];
  const answerOk = routes[`POST /api/preproduction/scripts/${SCRIPT_ID}`] as (request: FakeRequest) => FakeAnswer;
  routes[`POST /api/preproduction/scripts/${SCRIPT_ID}`] = (request) =>
    new Promise((resolve) => {
      waiting.push((outcome) =>
        resolve(outcome === "ok" ? answerOk(request) : { status: 500, body: { error: "R2 no respondió" } }),
      );
    });
  return { answered: () => waiting.length, settle: (index, outcome) => waiting[index]!(outcome) };
}

/** Types in an editable line of the script and leaves it, the way the person does (an empty text empties the line). */
function editLine(name: string, text: string): void {
  const line = screen.getByRole("textbox", { name });
  line.focus();
  line.innerHTML = text;
  fireEvent.input(line);
}

/** The labels of the options of the recommended hook, read by opening the menu. */
async function hookOptions(user: ReturnType<typeof userEvent.setup>): Promise<string[]> {
  await user.click(screen.getByRole("combobox", { name: "Gancho que recomendamos" }));
  const labels = (await screen.findAllByRole("option")).map((option) => option.textContent ?? "");
  await user.keyboard("{Escape}");
  return labels;
}

/** Removes a file of the list asking for it as the person does (the button and the dialog's confirmation). */
async function removeFileOf(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await user.click(await screen.findByRole("button", { name: `Quitar ${name}` }));
  await user.click(await screen.findByRole("button", { name: "Quitar" }));
}

const boxNamed = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
async function openTab(name: string): Promise<void> {
  const label = new RegExp(`^${name}`);
  fireEvent.mouseDown(await screen.findByRole("tab", { name: label }), { button: 0 });
  await screen.findByRole("tab", { name: label, selected: true });
}
async function pasteInto(user: ReturnType<typeof userEvent.setup>, name: string, text: string): Promise<void> {
  await user.clear(boxNamed(name));
  await user.click(boxNamed(name));
  await user.paste(text);
  await user.tab();
}
const refusalOnScreen = (reason: string) =>
  screen.findByText((shown) => shown.startsWith(`No se pudo guardar: ${reason}`));

describe("«Para grabar» y «Recursos para compartir»", () => {
  beforeAll(async () => {
    routes = baseRoutes();
    reloop = await startFakeReloop(routes);
  });
  beforeEach(() => {
    for (const key of Object.keys(routes)) delete routes[key];
    Object.assign(routes, baseRoutes());
    jobs = createFakeJobs();
    jobs.install(routes);
    reloop.requests.length = 0;
    copied = [];
    localStorage.clear();
    localStorage.setItem("auth_token", "local");
  });
  afterEach(() => {
    act(() => notify.clear());
    cleanup();
  });
  afterAll(async () => {
    await reloop.stop();
  });

  describe("a script saved before them", () => {
    it("opens with one quiet line to complete «Para grabar» and no resources, nothing that looks like an error", async () => {
      openScript(OLD_SCRIPT);
      await openPanel("Para grabar");
      const section = (await screen.findByRole("region", { name: "Para grabar" })) as HTMLElement;
      expect(within(section).getByText(/Todavía sin completar/)).toBeTruthy();
      expect(within(section).queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("tab", { name: "Para compartir" })).toBeNull();
    });

    it("«Completar» opens the fields to write it by hand and saves what is written with the version it had", async () => {
      const user = userWithClipboard();
      openScript(OLD_SCRIPT);
      await openPanel("Para grabar");
      await user.click(await screen.findByRole("button", { name: "Completar" }));
      await user.click(screen.getByRole("button", { name: "+ Sumar algo" }));
      await user.type(screen.getByRole("textbox", { name: "cosa para preparar 1" }), "Hoja impresa");
      fireEvent.blur(screen.getByRole("textbox", { name: "cosa para preparar 1" }));
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toEqual({
        para_grabar: { gancho: null, porque: "", preparar: ["Hoja impresa"], orden: [] },
        editado_base: 100,
      });
    });

    it("«Que lo complete Claude» asks for this script's plan", async () => {
      const user = userWithClipboard();
      openScript(OLD_SCRIPT);
      await openPanel("Para grabar");
      await user.click(await screen.findByRole("button", { name: "Que lo complete Claude" }));
      expect(await screen.findByText("En espera")).toBeTruthy();
      expect(jobs.sent).toMatchObject([{ kind: "script", resources: [`script:${SCRIPT_ID}`] }]);
      expect(jobs.sent[0]!.request).toContain("Para grabar");
    });
  });

  describe("completar un plan empezado", () => {
    const ask = { name: "Que lo complete Claude" };
    const diagnosis =
      "ERROR: el pedido del plan no respeta lo escrito. POR QUÉ: Claude lee el guion guardado y necesita el último cambio. CÓMO: ofrecé completar lo que falte y esperá el guardado en script-editor.tsx.";

    it("solo ofrece completar el plan si queda algún campo vacío", async () => {
      openScript(PLANNED_SCRIPT);
      await openPanel("Para grabar");
      assert.isNull(screen.queryByRole("button", ask), diagnosis);
      fireEvent.change(boxNamed("Por qué ese gancho"), { target: { value: " " } });
      assert.isNotNull(screen.queryByRole("button", ask), diagnosis);
    });

    it("espera el último cambio antes de enviar un solo pedido por lo que falta", async () => {
      const user = userWithClipboard();
      openScript({ ...PLANNED_SCRIPT, para_grabar: { ...PLANNED_SCRIPT.para_grabar, orden: [] } });
      await openPanel("Para grabar");
      const saves = holdSaves();
      const action = screen.queryByRole<HTMLButtonElement>("button", ask);
      assert.isNotNull(action, diagnosis);
      await user.type(boxNamed("cosa para preparar 1"), " y luz");
      await user.click(action);
      await waitFor(() => assert.equal(saves.answered(), 1, diagnosis));
      assert.isTrue(action.disabled, diagnosis);
      assert.isEmpty(jobs.sent, diagnosis);
      saves.settle(0, "ok");
      await screen.findByText("En espera");
      assert.deepInclude(
        served,
        { para_grabar: { ...PLANNED_SCRIPT.para_grabar, preparar: ["Camisa lisa y luz"], orden: [] } },
        diagnosis,
      );
      assert.lengthOf(jobs.sent, 1, diagnosis);
      assert.deepEqual(jobs.sent[0]!.resources, [`script:${SCRIPT_ID}`], diagnosis);
      assert.match(jobs.sent[0]!.request, /conservá lo que ya escribí/i, diagnosis);
    });

    it("permite pasar de completar a mano a pedir ayuda y no envía si falla el guardado", async () => {
      const user = userWithClipboard();
      openScript(OLD_SCRIPT);
      await openPanel("Para grabar");
      await user.click(screen.getByRole("button", { name: "Completar" }));
      await user.click(screen.getByRole("button", { name: "+ Sumar algo" }));
      await user.type(boxNamed("cosa para preparar 1"), "Papel");
      const action = screen.queryByRole<HTMLButtonElement>("button", ask);
      assert.isNotNull(action, diagnosis);
      const saves = holdSaves();
      await user.click(action);
      await waitFor(() => assert.equal(saves.answered(), 1, diagnosis));
      saves.settle(0, "fail");
      await screen.findByText(/No se pudo guardar/);
      assert.isEmpty(jobs.sent, diagnosis);
      assert.equal(boxNamed("cosa para preparar 1").value, "Papel", diagnosis);
      await user.click(action);
      await waitFor(() => assert.equal(saves.answered(), 2, diagnosis));
      saves.settle(1, "ok");
      await screen.findByText("En espera");
      assert.lengthOf(jobs.sent, 1, diagnosis);
    });
  });

  describe("lo que no es una línea del guion", () => {
    it("«Copiar guion» copia solo lo que se dice: ni «Para grabar» ni los recursos", async () => {
      const user = userWithClipboard();
      openScript({ ...SHARING_SCRIPT, ...PLANNED_SCRIPT, recursos: SHARING_SCRIPT.recursos });
      await user.click(await screen.findByRole("button", { name: "Copiar guion" }));
      await waitFor(() => expect(copied).toHaveLength(1));
      for (const notSaid of ["Camisa lisa", "Primero el cierre", "Es el más directo", "Acá está la guía", "GUIA"])
        expect(copied[0]).not.toContain(notSaid);
      expect(copied[0]).toContain("Una línea.");
    });

    it("no cambia cuánto dura el guion: las palabras cuentan solo las líneas", async () => {
      openScript(OLD_SCRIPT);
      const comparison = { name: "Duración por versión" };
      const before = (await screen.findByRole("table", comparison)).textContent;
      cleanup();
      openScript({ ...PLANNED_SCRIPT, ...SHARING_SCRIPT, para_grabar: PLANNED_SCRIPT.para_grabar });
      expect(
        (await screen.findByRole("table", comparison)).textContent,
        "ERROR: cambió la duración al sumar recursos. POR QUÉ: solo se cuenta lo que se dice. CÓMO: revisá las líneas de measureVersions en script-editor.tsx.",
      ).toBe(before);
    });
  });

  describe("when a save fails", () => {
    it("«Para grabar» tries the text again the next time the person leaves the box", async () => {
      openScript(PLANNED_SCRIPT);
      await openPanel("Para grabar");
      failNextSaves(1);
      const reason = await screen.findByRole("textbox", { name: "Por qué ese gancho" });
      fireEvent.change(reason, { target: { value: "Porque abre con la promesa." } });
      fireEvent.blur(reason);
      expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
      fireEvent.blur(reason);
      await waitFor(() =>
        expect(
          savesOf(),
          "ERROR: un guardado que falló quedó marcado como guardado. POR QUÉ: la persona ve el aviso pero al salir del campo de nuevo no se reintenta y lo escrito se pierde. CÓMO: use-recording-plan.ts y use-share-resources.ts desmarcan lo que falló (report de save en script-editor.tsx).",
        ).toHaveLength(2),
      );
      expect(savesOf()[1]).toMatchObject({ para_grabar: { porque: "Porque abre con la promesa." } });
    });

    it("the message of the resources is tried again the same way", async () => {
      openScript(SHARING_SCRIPT);
      await openPanel("Para compartir");
      failNextSaves(1);
      const message = await screen.findByRole("textbox", { name: "Mensaje para mandar con los archivos" });
      fireEvent.change(message, { target: { value: "Otro mensaje." } });
      fireEvent.blur(message);
      expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
      fireEvent.blur(message);
      await waitFor(() =>
        expect(
          savesOf(),
          "ERROR: un guardado que falló quedó marcado como guardado. POR QUÉ: la persona ve el aviso pero al salir del campo de nuevo no se reintenta y lo escrito se pierde. CÓMO: use-recording-plan.ts y use-share-resources.ts desmarcan lo que falló (report de save en script-editor.tsx).",
        ).toHaveLength(2),
      );
      expect(savesOf()[1]).toMatchObject({ recursos: { mensaje: "Otro mensaje." } });
    });

    it("a file that was uploaded but could not be listed does not stay on screen as if the script had it", async () => {
      routes[`POST /api/preproduction/scripts/${SCRIPT_ID}/files`] = { status: 200, body: GUIDE_FILE };
      const user = userWithClipboard();
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      failNextSaves(1);
      await user.upload(
        await screen.findByLabelText(/Sumar un archivo/),
        new File(["%PDF-1.4 test"], "guia.pdf", { type: "application/pdf" }),
      );
      expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
      await waitFor(() =>
        expect(
          screen.queryByText("PDF · 340 KB"),
          "ERROR: «Ver» daría 404: el guion no tiene ese archivo. POR QUÉ: la lista en pantalla no coincide con lo guardado. CÓMO: use-share-resources.ts vuelve a la lista guardada si el guardado falla.",
        ).toBeNull(),
      );
      expect(screen.getByText("Falta hacer el recurso antes de publicar")).toBeTruthy();
    });

    it.each([
      [
        "a file that could not be removed",
        async (user: ReturnType<typeof userWithClipboard>) => {
          await openPanel("Para compartir");
          failNextSaves(1);
          await removeFileOf(user, "guia.pdf");
        },
      ],
      [
        "«Ya lo grabé»",
        async (user: ReturnType<typeof userWithClipboard>) => {
          const recorded = await screen.findByRole("button", { name: /Ya lo grabé/ });
          failNextSaves(1);
          await user.click(recorded);
        },
      ],
    ])("%s that fails leaves nothing unsaved: leaving does not ask", async (_name, change) => {
      const user = userWithClipboard();
      const router = openScript(SHARING_SCRIPT);
      await change(user);
      const notice = await screen.findByText(/No se pudo guardar/);
      expect(notice.textContent).not.toContain("sigue acá sin guardar");
      void router.navigate({ to: "/ideas" });
      await waitFor(() =>
        expect(
          router.state.location.pathname,
          "ERROR: la página pregunta por un cambio que ya deshizo. POR QUÉ: no hay nada sin guardar, y mientras tanto tampoco muestra lo nuevo de Reloop. CÓMO: script-editor.tsx no anota en refusedFields los campos que vuelven solos a lo guardado.",
        ).toBe("/ideas"),
      );
    });

    it("a file that could not be removed comes back to the list", async () => {
      const user = userWithClipboard();
      openScript(SHARING_SCRIPT);
      await openPanel("Para compartir");
      failNextSaves(1);
      await user.click(await screen.findByRole("button", { name: "Quitar guia.pdf" }));
      await user.click(await screen.findByRole("button", { name: "Quitar" }));
      expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
      await waitFor(() => expect(screen.getByText("PDF · 340 KB")).toBeTruthy());
    });

    describe("two changes to the list of files, one behind the other", () => {
      const TWO_FILES = {
        ...SHARING_SCRIPT,
        recursos: { ...SHARING_SCRIPT.recursos, archivos: [GUIDE_FILE, PICTURE_FILE] },
      };

      it("the first removal fails and the second is saved: neither file comes back", async () => {
        const user = userWithClipboard();
        openScript(TWO_FILES);
        await openPanel("Para compartir");
        const saves = holdSaves();
        await removeFileOf(user, "guia.pdf");
        await removeFileOf(user, "plantilla.png");
        await waitFor(() => expect(saves.answered()).toBe(1));
        saves.settle(0, "fail");
        expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
        expect(
          screen.queryByText("guia.pdf"),
          "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
        ).toBeNull();
        await waitFor(() => expect(saves.answered()).toBe(2));
        saves.settle(1, "ok");
        await waitFor(() => expect(screen.getByText("Falta hacer el recurso antes de publicar")).toBeTruthy());
        expect(
          screen.queryByText("guia.pdf"),
          "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
        ).toBeNull();
        expect(
          screen.queryByText("plantilla.png"),
          "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
        ).toBeNull();
      });

      it("both removals fail: when the last one ends, both files are back", async () => {
        const user = userWithClipboard();
        openScript(TWO_FILES);
        await openPanel("Para compartir");
        const saves = holdSaves();
        await removeFileOf(user, "guia.pdf");
        await removeFileOf(user, "plantilla.png");
        await waitFor(() => expect(saves.answered()).toBe(1));
        saves.settle(0, "fail");
        await waitFor(() => expect(saves.answered()).toBe(2));
        saves.settle(1, "fail");
        await waitFor(() =>
          expect(
            screen.getByText("guia.pdf"),
            "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
          ).toBeTruthy(),
        );
        expect(
          screen.getByText("plantilla.png"),
          "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
        ).toBeTruthy();
      });

      it("the first removal is saved and the second fails: only the second file comes back", async () => {
        const user = userWithClipboard();
        openScript(TWO_FILES);
        await openPanel("Para compartir");
        const saves = holdSaves();
        await removeFileOf(user, "guia.pdf");
        await removeFileOf(user, "plantilla.png");
        await waitFor(() => expect(saves.answered()).toBe(1));
        saves.settle(0, "ok");
        await waitFor(() => expect(saves.answered()).toBe(2));
        saves.settle(1, "fail");
        await waitFor(() =>
          expect(
            screen.getByText("plantilla.png"),
            "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
          ).toBeTruthy(),
        );
        expect(
          screen.queryByText("guia.pdf"),
          "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
        ).toBeNull();
      });

      it("an upload crossed with a removal: the upload fails, the removal is saved, the list is what was saved", async () => {
        routes[`POST /api/preproduction/scripts/${SCRIPT_ID}/files`] = { status: 200, body: PICTURE_FILE };
        const user = userWithClipboard();
        openScript(SHARING_SCRIPT);
        await openPanel("Para compartir");
        const saves = holdSaves();
        await user.upload(
          await screen.findByLabelText(/Sumar un archivo/),
          new File(["png"], "plantilla.png", { type: "image/png" }),
        );
        await waitFor(() => expect(saves.answered()).toBe(1));
        await removeFileOf(user, "guia.pdf");
        saves.settle(0, "fail");
        await waitFor(() => expect(saves.answered()).toBe(2));
        saves.settle(1, "ok");
        // the removal's list was [plantilla.png]: that is what the server holds, and what the page shows
        await waitFor(() =>
          expect(
            screen.queryByText("guia.pdf"),
            "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
          ).toBeNull(),
        );
        expect(
          screen.getByText("plantilla.png"),
          "ERROR: la lista de archivos en pantalla no coincide con lo que el servidor guardó. POR QUÉ: un archivo que ya no está sigue visible (o uno que sigue está oculto) y «Ver» da 404 o el recurso se pierde. CÓMO: use-share-resources.ts solo deshace la pantalla si no hay un cambio más nuevo en curso, y al terminar el último muestra la lista del último guardado que el servidor aceptó.",
        ).toBeTruthy();
      });
    });

    it("a removed hook moves the recommendation back if its save failed", async () => {
      const user = userWithClipboard();
      openScript({
        ...PLANNED_SCRIPT,
        variantes: [{ dice: "Segundo gancho." }, { dice: "Tercer gancho." }],
        para_grabar: { ...PLANNED_SCRIPT.para_grabar, gancho: 3 },
      });
      await unfoldHooks();
      failNextSaves(1);
      await user.click(await screen.findByRole("button", { name: "Quitar el gancho 2" }));
      expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
      await openPanel("Para grabar");
      // the plan on screen was moved with the hook; the later save of the plan carries it again
      fireEvent.blur(screen.getByRole("textbox", { name: "Por qué ese gancho" }));
      await waitFor(() =>
        expect(
          savesOf().at(-1),
          "ERROR: un guardado que falló quedó marcado como guardado. POR QUÉ: la persona ve el aviso pero al salir del campo de nuevo no se reintenta y lo escrito se pierde. CÓMO: use-recording-plan.ts y use-share-resources.ts desmarcan lo que falló (report de save en script-editor.tsx).",
        ).toMatchObject({ para_grabar: { gancho: 2 } }),
      );
    });
  });

  describe("a pasted text over its limit", () => {
    const FULL_SCRIPT = { ...SHARING_SCRIPT, para_grabar: PLANNED_SCRIPT.para_grabar };
    type Saved = {
      para_grabar: Record<string, unknown>;
      recursos: Record<string, unknown>;
      pedido: Record<string, string>;
    };

    it.each<[string, string, number, string, (saved: Saved) => unknown]>([
      [
        "Para grabar",
        "Por qué ese gancho",
        MAX_RECORDING_REASON_LENGTH,
        "Para grabar, el porqué del gancho",
        (saved) => saved.para_grabar.porque,
      ],
      [
        "Para grabar",
        "cosa para preparar 1",
        MAX_RECORDING_ITEM_LENGTH,
        "Para grabar, la cosa para preparar 1",
        (saved) => (saved.para_grabar.preparar as string[])[0],
      ],
      [
        "Para compartir",
        "Mensaje para mandar con los archivos",
        MAX_SHARE_MESSAGE_LENGTH,
        "El mensaje para mandar con los archivos",
        (saved) => saved.recursos.mensaje,
      ],
      [
        "Para compartir",
        "Pregunta que sigue cuando contestan",
        MAX_FOLLOW_UP_QUESTION_LENGTH,
        "La pregunta que sigue",
        (saved) => saved.recursos.pregunta,
      ],
      ["Idea y pedido", "Palabra clave", MAX_KEYWORD_LENGTH, "La palabra clave", (saved) => saved.pedido.palabra],
      ["Idea y pedido", "Qué reciben", MAX_WHAT_IS_SENT_LENGTH, "Lo que reciben", (saved) => saved.pedido.que],
    ])(
      "%s, «%s»: stays whole and says why; shortened, it saves and the notice goes",
      async (tab, name, max, where, stored) => {
        const user = userEvent.setup();
        openScript(FULL_SCRIPT);
        await openTab(tab);
        const before = stored(served as Saved);
        const long = "x".repeat(max + 5);
        await pasteInto(user, name, long);

        expect(
          boxNamed(name).value,
          `ERROR: «${name}» cortó lo pegado. POR QUÉ: la persona pierde texto sin enterarse. CÓMO: ninguna caja de web/src/app/routes/preproduction lleva maxLength; el servidor lo rechaza y dice por qué.`,
        ).toBe(long);
        expect(await refusalOnScreen(`${where} tiene ${max + 5} caracteres y se admiten hasta ${max}`)).toBeTruthy();
        expect(boxNamed(name).value).toBe(long);
        expect(stored(served as Saved)).toBe(before);

        // it is kept when the person looks at another tab and comes back
        await openTab("Guion");
        await openTab(tab);
        expect(boxNamed(name).value).toBe(long);

        await pasteInto(user, name, "Más corto");
        await waitFor(() => expect(stored(served as Saved)).toBe("Más corto"));
        await waitFor(() => expect(screen.queryByText(/No se pudo guardar/)).toBeNull());
      },
    );

    it("going back to what was saved takes the notice away", async () => {
      const user = userEvent.setup();
      openScript(FULL_SCRIPT);
      await openTab("Para grabar");
      await pasteInto(user, "Por qué ese gancho", "x".repeat(MAX_RECORDING_REASON_LENGTH + 1));
      await refusalOnScreen("Para grabar, el porqué");
      await pasteInto(user, "Por qué ese gancho", "Es el más directo.");
      await waitFor(() => expect(screen.queryByText(/No se pudo guardar/)).toBeNull());
    });

    it("another field that saves neither takes the notice nor the text away, and leaving asks first", async () => {
      const user = userEvent.setup();
      const router = openScript(FULL_SCRIPT);
      await openTab("Idea y pedido");
      const long = "P".repeat(MAX_KEYWORD_LENGTH + 5);
      await pasteInto(user, "Palabra clave", long);
      await refusalOnScreen("La palabra clave tiene 35 caracteres");

      await openTab("Para grabar");
      await pasteInto(user, "Por qué ese gancho", "Otro motivo");
      await waitFor(() => expect((served as Saved).para_grabar.porque).toBe("Otro motivo"));
      await waitFor(() => expect(screen.getAllByText(/La palabra clave tiene 35 caracteres/)).toHaveLength(1));
      await openTab("Idea y pedido");
      expect(boxNamed("Palabra clave").value).toBe(long);

      // Claude saved another version meanwhile: it does not take away what is not saved
      served = { ...served, titulo: "La reescribió Claude", editado: 900 };
      act(() => void window.dispatchEvent(new Event("focus")));
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(boxNamed("Palabra clave").value).toBe(long);

      act(() => void router.navigate({ to: "/" }));
      await user.click(await screen.findByRole("button", { name: "Seguir editando" }));
      expect(router.state.location.pathname).toBe("/preproduction");
      expect(boxNamed("Palabra clave").value).toBe(long);
    });
  });

  describe("«Para grabar»", () => {
    it("shows the recommended hook with the number the page gives it, why, and the two lists", async () => {
      openScript(PLANNED_SCRIPT);
      await openPanel("Para grabar");
      const section = (await screen.findByRole("region", { name: "Para grabar" })) as HTMLElement;
      expect(within(section).getByRole("combobox", { name: "Gancho que recomendamos" }).textContent).toContain(
        "G2 · Segundo gancho.",
      );
      expect((within(section).getByRole("textbox", { name: "Por qué ese gancho" }) as HTMLTextAreaElement).value).toBe(
        "Es el más directo.",
      );
      expect(
        (within(section).getByRole("textbox", { name: "cosa para preparar 1" }) as HTMLTextAreaElement).value,
      ).toBe("Camisa lisa");
      expect((within(section).getByRole("textbox", { name: "paso para grabar 1" }) as HTMLTextAreaElement).value).toBe(
        "Primero el cierre",
      );
    });

    it("saves a removed item right away, sending the whole list", async () => {
      const user = userWithClipboard();
      openScript(PLANNED_SCRIPT);
      await openPanel("Para grabar");
      await user.click(await screen.findByRole("button", { name: "Quitar paso para grabar 1" }));
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toEqual({
        para_grabar: { gancho: 2, porque: "Es el más directo.", preparar: ["Camisa lisa"], orden: [] },
        editado_base: 100,
      });
    });

    describe("the recommended hook follows the hooks as they are on screen", () => {
      const THREE_HOOKS = {
        ...PLANNED_SCRIPT,
        variantes: [{ dice: "Segundo gancho." }, { dice: "Tercer gancho." }],
        para_grabar: { ...PLANNED_SCRIPT.para_grabar, gancho: 3 },
      };

      it("a new extra hook is offered as soon as it is written, and an edited first hook with its new text", async () => {
        const user = userWithClipboard();
        openScript(PLANNED_SCRIPT);
        await unfoldHooks();
        await user.click(screen.getByRole("button", { name: "Gancho extra" }));
        editLine("Gancho 3", "Un gancho recién escrito");
        editLine("Gancho", "Primero reescrito");
        await openPanel("Para grabar");
        expect(
          await hookOptions(user),
          "ERROR: las opciones de «Gancho que recomendamos» salen del texto con que abrió el guion. POR QUÉ: un gancho nuevo o editado no se puede recomendar hasta recargar. CÓMO: script-editor.tsx arma hookTexts con el texto actual de cada gancho (lineTexts y variantTexts).",
        ).toEqual([
          "Sin recomendar",
          "G1 · Primero reescrito",
          "G2 · Segundo gancho.",
          "G3 · Un gancho recién escrito",
        ]);
      });

      it("emptying a hook that comes before the recommended one keeps the recommendation on its hook, in the same save", async () => {
        openScript(THREE_HOOKS);
        await unfoldHooks();
        editLine("Gancho 2", "");
        await waitFor(() => expect(savesOf()).toHaveLength(1));
        expect(
          savesOf()[0],
          "ERROR: al vaciar un gancho la recomendación quedó en otro. POR QUÉ: el gancho vacío no se guarda y los que siguen cambian de número. CÓMO: onVariantInput (script-editor.tsx) mueve la recomendación con followHook y la guarda junto con las variantes.",
        ).toMatchObject({ variantes: [{ dice: "Tercer gancho." }], para_grabar: { gancho: 2 }, editado_base: 100 });
        await openPanel("Para grabar");
        expect(screen.getByRole("combobox", { name: "Gancho que recomendamos" }).textContent).toContain(
          "G2 · Tercer gancho.",
        );
      });

      it("emptying the recommended hook leaves «Sin recomendar»", async () => {
        openScript({ ...THREE_HOOKS, para_grabar: { ...THREE_HOOKS.para_grabar, gancho: 2 } });
        await unfoldHooks();
        editLine("Gancho 2", "");
        await waitFor(() => expect(savesOf()).toHaveLength(1));
        expect(savesOf()[0]).toMatchObject({ variantes: [{ dice: "Tercer gancho." }], para_grabar: { gancho: null } });
        await openPanel("Para grabar");
        expect(screen.getByRole("combobox", { name: "Gancho que recomendamos" }).textContent).toContain(
          "Sin recomendar",
        );
      });

      it("with an empty hook in the middle the menu, the labels of the page and what is saved use the same numbers", async () => {
        const user = userWithClipboard();
        openScript(THREE_HOOKS);
        await unfoldHooks();
        editLine("Gancho 2", "");
        await waitFor(() => expect(savesOf()).toHaveLength(1));
        await openPanel("Para grabar");
        expect(
          await hookOptions(user),
          "ERROR: el menú numera un gancho vacío del medio. POR QUÉ: «G3» en el menú sería «G2» en lo guardado y la recomendación apuntaría a otro gancho. CÓMO: hookChoices numera solo los ganchos con texto, igual que lo que se guarda.",
        ).toEqual(["Sin recomendar", "G1 · Primer gancho del guion.", "G2 · Tercer gancho."]);
        // the script stays mounted behind the current tab
        const script = within(screen.getByRole("list", { name: "Tu guion", hidden: true }));
        expect(
          [script.queryByText("G2") !== null, script.queryByText("G3") !== null, script.queryByText("Nuevo") !== null],
          "ERROR: la fila del tercer gancho sigue rotulada «G3» con un hueco vacío arriba. POR QUÉ: la página y lo guardado numeran distinto. CÓMO: los rótulos de las filas de script-editor.tsx cuentan solo las filas con texto y la vacía queda como «Nuevo».",
        ).toEqual([true, false, true]);
      });
    });

    it("removing a hook keeps the recommendation on the same hook and saves it in the same change as the hooks", async () => {
      const user = userWithClipboard();
      openScript({
        ...PLANNED_SCRIPT,
        variantes: [{ dice: "Segundo gancho." }, { dice: "Tercer gancho." }],
        para_grabar: { ...PLANNED_SCRIPT.para_grabar, gancho: 3 },
      });
      await unfoldHooks();
      await user.click(await screen.findByRole("button", { name: "Quitar el gancho 2" }));
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toMatchObject({
        variantes: [{ dice: "Tercer gancho." }],
        para_grabar: { gancho: 2 },
        editado_base: 100,
      });
      await openPanel("Para grabar");
      expect(
        screen.getByRole("combobox", { name: "Gancho que recomendamos" }).textContent,
        "ERROR: al quitar el gancho 2 la recomendación quedó en un gancho que no era. POR QUÉ: se guarda por número y G3 pasa a ser G2. CÓMO: removeVariant (script-editor.tsx) mueve la recomendación con hookAfterRemoving.",
      ).toContain("G2 · Tercer gancho.");
    });

    it("removing the recommended hook leaves «Sin recomendar»", async () => {
      const user = userWithClipboard();
      openScript({ ...PLANNED_SCRIPT, variantes: [{ dice: "Segundo gancho." }, { dice: "Tercer gancho." }] });
      await unfoldHooks();
      await user.click(await screen.findByRole("button", { name: "Quitar el gancho 2" }));
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toMatchObject({ para_grabar: { gancho: null }, variantes: [{ dice: "Tercer gancho." }] });
      await openPanel("Para grabar");
      expect(screen.getByRole("combobox", { name: "Gancho que recomendamos" }).textContent).toContain("Sin recomendar");
    });

    it("removing a hook that is not the recommended one or before it changes nothing in the plan", async () => {
      const user = userWithClipboard();
      openScript({
        ...PLANNED_SCRIPT,
        variantes: [{ dice: "Segundo gancho." }, { dice: "Tercer gancho." }],
        para_grabar: { ...PLANNED_SCRIPT.para_grabar, gancho: 1 },
      });
      await unfoldHooks();
      await user.click(await screen.findByRole("button", { name: "Quitar el gancho 3" }));
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).not.toHaveProperty("para_grabar");
    });

    it("saves the reason after a pause or on leaving the box, once", async () => {
      openScript(PLANNED_SCRIPT);
      await openPanel("Para grabar");
      const reason = await screen.findByRole("textbox", { name: "Por qué ese gancho" });
      fireEvent.change(reason, { target: { value: "Porque abre con la promesa." } });
      fireEvent.blur(reason);
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toMatchObject({ para_grabar: { porque: "Porque abre con la promesa." } });
      fireEvent.blur(reason);
      expect(savesOf()).toHaveLength(1);
    });
  });

  describe("«Recursos para compartir»", () => {
    it("a video that asks to comment a word shows its section with the word from the request and a warning while no file is there", async () => {
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      const section = (await screen.findByRole("region", { name: "Recursos para compartir" })) as HTMLElement;
      expect(within(section).getByText("GUIA")).toBeTruthy();
      expect(within(section).getByText("Falta hacer el recurso antes de publicar")).toBeTruthy();
      expect(within(section).getByText("la guía en PDF")).toBeTruthy();
    });

    it("a video that promises nothing and has nothing loaded does not show the section", async () => {
      openScript({ ...OLD_SCRIPT, pedido: { tipo: "guardar", palabra: "", que: "" } });
      await openPanel("Para grabar");
      await screen.findByRole("region", { name: "Para grabar" });
      expect(screen.queryByRole("tab", { name: "Para compartir" })).toBeNull();
    });

    it("something already loaded keeps the section even if the request no longer promises", async () => {
      openScript({ ...SHARING_SCRIPT, pedido: { tipo: "guardar", palabra: "", que: "" } });
      await openPanel("Para compartir");
      expect(await screen.findByRole("region", { name: "Recursos para compartir" })).toBeTruthy();
    });

    it("lists each file with its size and where to see it and to download it, with no warning", async () => {
      openScript({ ...SHARING_SCRIPT, recursos: { ...SHARING_SCRIPT.recursos, archivos: [GUIDE_FILE, PICTURE_FILE] } });
      await openPanel("Para compartir");
      const section = (await screen.findByRole("region", { name: "Recursos para compartir" })) as HTMLElement;
      expect(within(section).queryByText("Falta hacer el recurso antes de publicar")).toBeNull();
      const files = within(within(section).getByRole("list", { name: "Archivos para compartir" })).getAllByRole(
        "listitem",
      );
      expect(files).toHaveLength(2);
      expect(within(files[0]!).getByText("PDF · 340 KB")).toBeTruthy();
      expect(within(files[0]!).getByRole("link", { name: "Ver" }).getAttribute("href")).toBe(
        `/api/preproduction/scripts/${SCRIPT_ID}/files/${FILE_ID}`,
      );
      const download = within(files[0]!).getByRole("link", { name: "Descargar" });
      expect(download.getAttribute("href")).toBe(`/api/preproduction/scripts/${SCRIPT_ID}/files/${FILE_ID}?download=1`);
      expect(download.getAttribute("download")).toBe("guia.pdf");
      expect(within(files[1]!).getByText("Imagen PNG · 1 KB")).toBeTruthy();
    });

    it("copies the message and the question as written", async () => {
      const user = userWithClipboard();
      openScript(SHARING_SCRIPT);
      await openPanel("Para compartir");
      await user.click(await screen.findByRole("button", { name: "Copiar mensaje" }));
      await user.click(screen.getByRole("button", { name: "Copiar pregunta" }));
      await waitFor(() => expect(copied).toEqual(["Acá está la guía.", "¿Qué te pareció?"]));
    });

    it("has nothing to copy until something is written", async () => {
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      const copy = await screen.findByRole("button", { name: "Copiar mensaje" });
      expect((copy as HTMLButtonElement).disabled).toBe(true);
    });

    it("saves the message with its version when the box is left", async () => {
      openScript(SHARING_SCRIPT);
      await openPanel("Para compartir");
      const message = await screen.findByRole("textbox", { name: "Mensaje para mandar con los archivos" });
      fireEvent.change(message, { target: { value: "Acá tenés la guía." } });
      fireEvent.blur(message);
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toEqual({
        recursos: { mensaje: "Acá tenés la guía.", pregunta: "¿Qué te pareció?" },
        editado_base: 100,
      });
    });

    it("uploads a picked file, lists it in the script and shows it", async () => {
      routes[`POST /api/preproduction/scripts/${SCRIPT_ID}/files`] = { status: 200, body: GUIDE_FILE };
      const user = userWithClipboard();
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      const picker = await screen.findByLabelText(/Sumar un archivo/);
      await user.upload(picker, new File(["%PDF-1.4 test"], "guia.pdf", { type: "application/pdf" }));

      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toEqual({
        recursos: { archivos: [{ id: FILE_ID, nombre: "guia.pdf" }] },
        editado_base: 100,
      });
      const upload = reloop.requests.find((request) => request.path.includes("/files"));
      expect(upload?.path).toBe(`/api/preproduction/scripts/${SCRIPT_ID}/files?name=guia.pdf`);
      expect(upload?.body).toBe("%PDF-1.4 test");
      expect(await screen.findByText("PDF · 340 KB")).toBeTruthy();
      expect(screen.queryByText("Falta hacer el recurso antes de publicar")).toBeNull();
    });

    it("says why a file that cannot be shared was not sent, without uploading it", async () => {
      const user = userWithClipboard();
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      const picker = await screen.findByLabelText(/Sumar un archivo/);
      fireEvent.change(picker, {
        target: { files: [new File(["x"], "programa.exe", { type: "application/x-msdownload" })] },
      });
      expect(await screen.findByText(/«programa.exe» no se puede compartir/)).toBeTruthy();
      expect(reloop.requests.some((request) => request.path.includes("/files"))).toBe(false);
      void user;
    });

    it("shows what Reloop said when the upload fails and lists nothing", async () => {
      routes[`POST /api/preproduction/scripts/${SCRIPT_ID}/files`] = {
        status: 413,
        body: { error: "El archivo pesa demasiado: se admiten hasta 10 MB" },
      };
      const user = userWithClipboard();
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      await user.upload(
        await screen.findByLabelText(/Sumar un archivo/),
        new File(["%PDF-1.4"], "guia.pdf", { type: "application/pdf" }),
      );
      expect(await screen.findByText(/No se pudo subir «guia.pdf»: .*10 MB/)).toBeTruthy();
      expect(savesOf()).toHaveLength(0);
      expect(screen.getByText("Falta hacer el recurso antes de publicar")).toBeTruthy();
    });

    it("removes a file after asking and saves the list without it", async () => {
      const user = userWithClipboard();
      openScript(SHARING_SCRIPT);
      await openPanel("Para compartir");
      await user.click(await screen.findByRole("button", { name: "Quitar guia.pdf" }));
      await user.click(await screen.findByRole("button", { name: "Quitar" }));
      await waitFor(() => expect(savesOf()).toHaveLength(1));
      expect(savesOf()[0]).toEqual({ recursos: { archivos: [] }, editado_base: 100 });
      expect(await screen.findByText("Falta hacer el recurso antes de publicar")).toBeTruthy();
    });

    it("keeps the file if the person does not confirm", async () => {
      const user = userWithClipboard();
      openScript(SHARING_SCRIPT);
      await openPanel("Para compartir");
      await user.click(await screen.findByRole("button", { name: "Quitar guia.pdf" }));
      await user.click(await screen.findByRole("button", { name: "Cancelar" }));
      expect(savesOf()).toHaveLength(0);
      expect(screen.getByText("PDF · 340 KB")).toBeTruthy();
    });

    it("«Que lo haga Claude» asks for it with the word and what is sent", async () => {
      const user = userWithClipboard();
      openScript(PROMISING_SCRIPT);
      await openPanel("Para compartir");
      await user.click(await screen.findByRole("button", { name: "Que lo haga Claude" }));
      expect(await screen.findByText("En espera")).toBeTruthy();
      expect(jobs.sent).toMatchObject([{ kind: "script", resources: [`script:${SCRIPT_ID}`] }]);
      expect(jobs.sent[0]!.request).toContain("«GUIA»");
      expect(jobs.sent[0]!.request).toContain("la guía en PDF");
    });
  });
});
