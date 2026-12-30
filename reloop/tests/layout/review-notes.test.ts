// @vitest-environment node
/**
 * What a reading found, from the summary to its words: what stops the script first, one objection to start with, and
 * what the person can do with each one. A reading of another version opens that version and approves nothing.
 * `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newContentId } from "../../web/src/comun/content-id.ts";
import type { ReadingObservation, ScriptVerdicts, ScriptVersion } from "../../web/src/comun/script-verdicts.ts";
import { inViewWithoutScrolling } from "./in-page-checks.ts";
import { startApp, type TestApp } from "./real-browser.ts";
import { tone } from "./tone.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: una observación no llega a su frase, pierde su versión o cambia algo sin permiso. POR QUÉ: la persona " +
  "corrige otra cosa o da por aprobado lo que nadie leyó. CÓMO: revisá version-verdict.tsx, passage-notes.tsx y " +
  "app/document-chat/document-chat.tsx.";
const audioIssue =
  "ERROR: falló la escucha del recorte de una observación. POR QUÉ: el audio debe corresponder a una frase hablada, " +
  "reproducirse en el dispositivo y descartarse al editarla. CÓMO: revisá passage-notes.tsx y take-audio.tsx.";
const SHOT = process.env.SHOT;
const asClaude = { "x-reloop-author": "claude" };

const SCRIPT = {
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última planilla?" }],
  variantes: [{ dice: "Hay dos planillas iguales." }],
  partes: ["Abrí las dos planillas.", "Mandaste el mensaje y vendiste.", "Compará la hora."].map((texto) => ({
    texto,
  })),
  cierre: "Con esto no te equivocás nunca.",
};
type Sent = ReadingObservation;
const note = (at: string, kind: Sent["kind"], quote: string, changes: Partial<Sent> = {}): Sent => ({
  at,
  field: "text",
  quote,
  kind,
  reason: `Motivo de ${quote}.`,
  fix: `Cambio de ${quote}.`,
  ...changes,
});
const FOUND = [
  note("C", "error", "no te equivocás nunca"),
  note("B3", "estimate", "la hora"),
  note("B1", "editorial", "las dos planillas"),
  note("B3", "editorial", "Compará"),
  note("G", "editorial", "la última planilla", { opening: 1 }),
  note("B2", "error", "vendiste"),
];

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const scriptPath = (id: string) => `${app.url}/api/preproduction/scripts/${id}`;
const verdictsOf = async (page: Page, id: string): Promise<ScriptVerdicts> =>
  (await page.request.get(`${scriptPath(id)}/verdicts`)).json();
const textsOf = async (page: Page, id: string) => {
  const { ganchos, variantes, partes, cierre } = await (await page.request.get(scriptPath(id))).json();
  return [ganchos, variantes, partes]
    .flat()
    .map(({ dice, texto }) => dice ?? texto)
    .concat(cierre);
};
const messagesOf = async (page: Page, id: string) =>
  (await (await page.request.get(`${scriptPath(id)}/chat`)).json()).messages ?? [];

async function newScript(page: Page, id: string, data: object = SCRIPT): Promise<ScriptVersion[]> {
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(scriptPath(id), { data, headers: asClaude });
  expect(saved.status(), `${issue}`).toBe(200);
  return (await verdictsOf(page, id)).versions;
}

async function sendReading(page: Page, id: string, versions: ScriptVersion[], observations: Sent[]) {
  const answer = await page.request.post(`${scriptPath(id)}/verdicts`, {
    data: {
      fingerprint: id,
      decision: observations.some(({ kind, severity }) => kind === "error" || severity === "blocking")
        ? "blocked"
        : "candidate",
      score: 8.4,
      best: versions.length,
      versions: versions.map(({ opening, id: version }) => ({ opening, id: version })),
      impressions: Object.fromEntries(
        versions.map(({ opening }) => [opening, { understood: "Hay dos.", expects: "Cuál es.", leave: "Si tarda." }]),
      ),
      observations,
      blind: true,
      missing: [],
    },
  });
  expect(answer.status(), `${issue}`).toBe(200);
  return answer.json();
}

const open = async (page: Page, id: string) => {
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).waitFor({ timeout: 30_000 });
};
const verdictOf = (page: Page) => page.getByRole("button", { name: /^Borrador · / }).first();
const first = (page: Page) => page.getByRole("list", { name: "Lo primero que encontró la lectura" }).first();
const rest = (page: Page) => page.getByRole("list", { name: "El resto de la lectura" }).first();
const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const about = (page: Page, reason: string) => page.getByRole("group", { name: new RegExp(`: ${reason}`) });
const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent);
const marked = (page: Page) =>
  page.evaluate(() => [...(CSS.highlights.get("commented-words") ?? [])].map((range) => String(range)));
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

describe.each(Object.entries(BROWSERS))("Lo que encontró una lectura, en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";
  const shoot = async (page: Page, shot: string) => {
    if (SHOT) await page.screenshot({ path: `${SHOT}/notes-${shot}-${name}.png` });
  };

  it.each([
    ["editorial", "advice", "Descartar con motivo", "candidate", /^Versión aprobada · /],
    ["bloqueante", "blocking", "Responder", "blocked", /^Borrador · /],
  ] as const)(
    "conserva el motivo al descartar o responder un aviso %s de la descripción del texto corto",
    async (_label, severity, action, decision, verdictLabel) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
        const id = `20261230-1530${severity === "advice" ? "7" : "8"}${tag}`;
        const quote = "Consultá la hora";
        const long = `${"Compará las planillas que te mandaron. ".repeat(18)}${quote} del archivo. ${quote} del original.`;
        const description = {
          titulo: "Dos planillas",
          forma: "texto_corto",
          ganchos: [{ dice: `${quote}.` }],
          descripcion: severity === "blocking" ? long : `Antes de enviarla, ${quote} del original.`,
        };
        const versions = await newScript(page, id, description);
        await sendReading(page, id, versions, [note("D", "editorial", quote, { severity })]);
        const { versions: read, editado } = await verdictsOf(page, id);
        const observation = read[0]!.verdict!.observations[0]!.id;
        const history = `${app.url}/api/history/scripts/${id}`;
        const wrongField = await page.request.post(`${history}/comments`, {
          data: {
            id: newContentId(),
            observation,
            text: "Eso lo muestra el gancho.",
            quote,
            place: { field: "hook-1", before: "", after: ".", version: String(editado), alone: true },
          },
        });
        expect(wrongField.status(), `${issue}`).toBe(409);
        expect((await wrongField.json()).error, `${issue}`).toContain("no corresponde a esa frase");
        await open(page, id);
        const verdict = page.getByRole("button", { name: verdictLabel }).first();
        await verdict.press("Enter");
        await first(page).getByRole("button", { name: "Descripción" }).press("Enter");
        const finding = about(page, `Motivo de ${quote}`);
        await finding.waitFor();
        const answer = finding.getByRole("button", { name: action });
        expect(await answer.count(), `${issue}`).toBe(1);
        await answer.press("Enter");
        const reply = page.getByRole("textbox", { name: `Tu respuesta a «Motivo de ${quote}.»` });
        await reply.fill("La hora del original se muestra con un ejemplo.");
        await reply.press("Control+Enter");
        const response = "Tu respuesta: La hora del original se muestra con un ejemplo.";
        await finding.getByText(response).waitFor();
        await page.reload();
        await verdict.press("Enter");
        const notes = severity === "advice" ? rest(page) : first(page);
        await notes.getByRole("button", { name: /^Descripción/ }).press("Enter");
        await finding.getByText(response).waitFor();
        const { comments } = await (await page.request.get(history)).json();
        expect(comments, `${issue}`).toEqual([
          expect.objectContaining({
            quote,
            place: expect.objectContaining({ field: "description", before: "", after: "", alone: false }),
            observation: { id: observation, reason: `Motivo de ${quote}.` },
          }),
        ]);
        expect((await verdictsOf(page, id)).verdicts, `${issue}`).toMatchObject([{ decision }]);
        const refused = await page.request.post(`${scriptPath(id)}/chat`, {
          data: {
            id: newContentId(),
            text: "Resolvé este comentario.",
            provider: "claude",
            comments: [comments[0].id],
          },
        });
        expect(refused.status(), `${issue}`).toBe(409);
        expect(await messagesOf(page, id), `${issue}`).toEqual([]);
        await chatOf(page)
          .getByRole("button", { name: /^Comentarios/ })
          .press("Enter");
        await page.getByText("Respuesta sobre la descripción de la V1.").waitFor();
        await expect
          .poll(() => page.getByRole("checkbox", { name: /Elegir el comentario/ }).isEnabled(), { message: issue })
          .toBe(false);
        await page.getByRole("button", { name: /^Más para el comentario/ }).press("Enter");
        expect(await page.getByRole("menuitem", { name: "Pedir alternativas" }).isEnabled(), `${issue}`).toBe(false);
      } finally {
        await browser.close();
      }
    },
    45_000,
  );

  it.each([320, 1280])(
    "a %i px escucha el audio local de la frase sin cambiar el guion",
    async (width) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const id = `20261230-9${tag}${String(width).padStart(4, "0")}`;
        await sendReading(page, id, await newScript(page, id), [
          ...FOUND,
          note("B2", "editorial", "Mandaste el mensaje"),
        ]);
        await open(page, id);
        await verdictOf(page).press("Enter");
        await first(page).getByRole("button", { name: "Línea 2" }).press("Enter");
        const observation = about(page, "Motivo de vendiste");
        const input = observation.getByLabel(/^(Elegir audio del tramo|Cambiar audio)$/);
        const file = { name: "frase-de-prueba.wav", mimeType: "audio/wav", buffer: tone(6).fill(0, 44) };
        const writes: string[] = [];
        page.on("request", (request) => {
          if (request.url().startsWith(app.url) && !["GET", "HEAD"].includes(request.method()))
            writes.push(request.url());
        });
        await expect
          .poll(() => input.count(), { message: `${audioIssue} Debe haber un selector en la frase.` })
          .toBe(1);
        await shoot(page, `audio-vacio-${width}`);
        await input.setInputFiles({ ...file, buffer: Buffer.from("audio inválido") });
        await observation.getByRole("alert").getByText("No se pudo reproducir. Elegí otro audio.").waitFor();
        await input.setInputFiles(file);
        const audio = observation.locator("audio");
        await expect
          .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).readyState), {
            message: `${audioIssue} El WAV válido debe cargar.`,
          })
          .toBeGreaterThan(1);
        await observation.getByRole("button", { name: "Escuchar", exact: true }).press("Enter");
        await expect
          .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).paused), {
            message: `${audioIssue} Escuchar debe iniciar la reproducción.`,
          })
          .toBe(false);
        await audio.evaluate((element) => {
          (element as HTMLAudioElement).currentTime = 4;
        });
        await expect
          .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).currentTime), {
            message: `${audioIssue} El recorte debe seguir después del límite de una apertura.`,
          })
          .toBeGreaterThan(4);
        const second = about(page, "Motivo de Mandaste el mensaje");
        await second.getByLabel("Elegir audio del tramo").setInputFiles(file);
        await second.getByRole("button", { name: "Escuchar", exact: true }).press("Enter");
        await expect
          .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).paused), {
            message: `${audioIssue} La segunda escucha debe pausar la primera.`,
          })
          .toBe(true);
        expect(
          await audio.evaluate((element) => (element as HTMLAudioElement).currentSrc),
          `${audioIssue} El origen debe ser una URL de objeto local.`,
        ).toMatch(/^blob:/);
        expect(
          await overflow(page),
          `${audioIssue} Los controles deben caber en el ancho de la pantalla.`,
        ).toBeLessThanOrEqual(0);
        expect(writes, `${audioIssue} Reproducir no debe escribir en el servidor.`).toEqual([]);
        await second.getByRole("button", { name: "Pausar", exact: true }).press("Enter");
        await shoot(page, `audio-${width}`);
        await page.getByRole("textbox", { name: "Línea 2", exact: true }).fill("Otra frase para esta versión.");
        await observation.waitFor({ state: "hidden" });
        expect(await audio.count(), `${audioIssue} Al editar la frase debe desaparecer el reproductor.`).toBe(0);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("lleva al aviso bloqueante con el intervalo estimado de cada apertura", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261230-15309${tag}`;
      const versions = await newScript(page, id);
      await sendReading(page, id, versions, [
        note("B1", "editorial", "las dos planillas", {
          severity: "blocking",
          intervals: {
            "1": { source: "estimated", start: 2, end: 3.25 },
            "2": { source: "estimated", start: 4, end: 5.25 },
          },
        }),
      ]);
      await open(page, id);
      await verdictOf(page).press("Enter");
      await first(page).getByText("Bloquea la aprobación").waitFor();
      await first(page).getByRole("button", { name: "Línea 1" }).press("Enter");
      const finding = about(page, "Motivo de las dos planillas");
      await finding.getByText("G1 · 2–3,25 s estimados · G2 · 4–5,25 s estimados").waitFor();
      await finding.getByRole("button", { name: "Responder", exact: true }).waitFor();
      expect(await overflow(page), `${issue}`).toBeLessThanOrEqual(0);
    } finally {
      await browser.close();
    }
  });

  it("conserva cada cambio de la misma frase sin repetirlo por apertura", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
      const id = `20261230-6${tag}0000`;
      const versions = await newScript(page, id, {
        ...SCRIPT,
        partes: [{ texto: "Compará la fecha.", pantalla: "Compará la fecha." }],
      });
      const fixes = ["Mostrá el día.", "Nombrá el mes.", "Escribí el día."] as const;
      await sendReading(
        page,
        id,
        versions,
        fixes.map((fix, index) => note("B1", "error", "la fecha", { field: index === 2 ? "card" : "text", fix })),
      );
      await open(page, id);
      await verdictOf(page).press("Enter");
      const links = first(page).getByRole("button", { name: "Línea 1" });
      expect(await links.count(), `${issue}`).toBe(fixes.length);
      await links.first().press("Enter");
      const groups = about(page, "Motivo de la fecha");
      await groups.first().waitFor();
      expect(await groups.allTextContents(), `${issue}`).toEqual(fixes.map((fix) => expect.stringContaining(fix)));
      expect(
        await groups.filter({ hasText: fixes[0] }).getByLabel("Elegir audio del tramo").count(),
        `${audioIssue}`,
      ).toBe(1);
      expect(
        await groups.filter({ hasText: fixes[2] }).getByLabel("Elegir audio del tramo").count(),
        `${audioIssue} Una observación sobre la placa no ofrece audio de la frase.`,
      ).toBe(0);
      await shoot(page, "same-words");
    } finally {
      await browser.close();
    }
  });

  it.each([
    [320, 700],
    [375, 812],
    [1280, 800],
  ])(
    "a %i px, con el teclado, va de lo que frena a su frase y de ahí a responder",
    async (width, height) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height } });
        const id = `20261230-1${tag}${String(width).padStart(4, "0")}`;
        await sendReading(page, id, await newScript(page, id), FOUND);
        await open(page, id);
        await verdictOf(page).focus();
        await page.keyboard.press("Enter");
        await first(page).waitFor();
        // every error, one objection and the rest by phrase. An estimate is never the advice
        expect(await first(page).getByRole("listitem").allTextContents(), `${issue}`).toEqual([
          "Error comprobadoLínea 2Motivo de vendiste. Cambio: Cambio de vendiste.",
          "Error comprobadoCierreMotivo de no te equivocás nunca. Cambio: Cambio de no te equivocás nunca.",
          "Para empezarGanchoMotivo de la última planilla. Cambio: Cambio de la última planilla.",
        ]);
        expect(await rest(page).getByRole("button").allTextContents(), `${issue}`).toEqual([
          "Línea 1: 1 objeción",
          "Línea 3: 1 objeción, 1 estimación",
        ]);
        await shoot(page, `summary-${width}`);

        await first(page).getByRole("button", { name: "Línea 2" }).focus();
        await page.keyboard.press("Enter");
        await expect.poll(() => marked(page), { message: issue }).toEqual(["vendiste"]);
        await expect.poll(() => focused(page), { message: issue }).toBe("error");
        const error = about(page, "Motivo de vendiste");
        await expect.poll(() => inViewWithoutScrolling(error), { message: issue }).toMatchObject({ inView: true });
        await shoot(page, `phrase-${width}`);
        expect(await overflow(page), `${issue}`).toBeLessThanOrEqual(0);

        // the objection is answered: the next one takes its place
        await first(page).getByRole("button", { name: "Gancho" }).press("Enter");
        await about(page, "Motivo de la última planilla")
          .getByRole("button", { name: "Descartar con motivo" })
          .press("Enter");
        const box = page.getByRole("textbox", { name: "Tu respuesta a «Motivo de la última planilla.»" });
        await expect.poll(() => box.evaluate((node) => node === document.activeElement), { message: issue }).toBe(true);
        await page.keyboard.type("En la toma se ven las dos.");
        await shoot(page, `answer-${width}`);
        // La respuesta ya está guardada aunque siga en viaje la actualización de Versiones.
        const historyUrl = `${app.url}/api/history/scripts/${id}`;
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route(
          historyUrl,
          async (route) => {
            await pending;
            await route.continue();
          },
          { times: 1 },
        );
        await page.keyboard.press("Control+Enter");
        await page.getByText("Tu respuesta: En la toma se ven las dos.").waitFor();
        const items = first(page).getByRole("listitem");
        await expect.poll(() => items.nth(2).textContent(), { message: issue }).toMatch(/^Para empezarLínea 1/);

        // an error that was answered still stops the script
        await error.getByRole("button", { name: "Responder" }).press("Enter");
        const reply = page.getByRole("textbox", { name: "Tu respuesta a «Motivo de vendiste.»" });
        await expect
          .poll(() => reply.evaluate((node) => node === document.activeElement), { message: issue })
          .toBe(true);
        release();
        await page.keyboard.type("Fue así.");
        await page.keyboard.press("Control+Enter");
        await page.getByText("Tu respuesta: Fue así.").waitFor();
        await page.reload();
        await verdictOf(page).press("Enter");
        await expect
          .poll(() => items.allTextContents(), { message: issue, timeout: 10_000 })
          .toEqual([
            expect.stringMatching(/^Error comprobadoLínea 2/),
            expect.stringMatching(/^Error comprobadoCierre/),
            expect.stringMatching(/^Para empezarLínea 1/),
          ]);
        expect(await verdictOf(page).textContent(), `${issue}`).toContain("hay que corregir antes de grabar");
        // an answer is not a request: nothing is chosen for Faro
        await chatOf(page)
          .getByRole("button", { name: /Comentarios/ })
          .press("Enter");
        await page.getByRole("button", { name: "Elegí qué resolver con Faro" }).waitFor();
        await page.getByText("Le respondés a la lectura: «Motivo de vendiste.»").waitFor();
        await shoot(page, `comments-${width}`);
        expect(await messagesOf(page, id), `${issue}`).toEqual([]);
        expect(await overflow(page), `${issue}`).toBeLessThanOrEqual(0);

        // without the answer, the objection is back
        const { comments } = await (await page.request.get(`${app.url}/api/history/scripts/${id}`)).json();
        const discarded = comments.find(({ text }: { text: string }) => text === "En la toma se ven las dos.");
        await page.request.delete(`${app.url}/api/history/scripts/${id}/comments/${discarded.id}`);
        await page.reload();
        await verdictOf(page).press("Enter");
        await expect
          .poll(() => items.nth(2).textContent(), { message: issue, timeout: 10_000 })
          .toMatch(/^Para empezarGancho/);
      } finally {
        await browser.close();
      }
    },
    120_000,
  );

  it.each(["actualizar", "reintentar"])(
    "al %s pide el cambio una sola vez y permite aceptarlo y deshacerlo",
    async (recovery) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        const id = `20261230-${recovery === "actualizar" ? 7 : 2}${tag}0000`;
        await sendReading(page, id, await newScript(page, id), FOUND);
        await open(page, id);
        const requests: string[] = [];
        page.on("request", (request) => {
          if (request.method() === "POST" && /\/(chat|verdicts)/.test(request.url())) requests.push(request.url());
        });
        const message = page.getByRole("textbox", { name: "Tu mensaje para Faro" });
        await message.fill("Algo que estaba escribiendo");
        const third = page.getByRole("textbox", { name: "Línea 3", exact: true });
        await third.press("Control+End");
        await page.keyboard.type(" Dale.");
        for (let index = 0; index < " Dale.".length; index++) await page.keyboard.press("Backspace");
        await third.blur();
        const verdict = page.getByRole("button", { name: /hay que corregir antes de grabar/ }).first();
        await verdict.press("Enter", { timeout: 15_000 });
        // writing asks nobody
        expect(requests, `${issue}`).toEqual([]);

        await first(page).getByRole("button", { name: "Línea 2" }).press("Enter");
        const error = about(page, "Motivo de vendiste");
        const change = error.getByRole("button", { name: "Proponer el cambio" });
        // the answer to the first try is lost and nobody knows it arrived: trying again is the same message
        const tried: string[] = [];
        await page.route(`**/api/preproduction/scripts/${id}/chat`, async (route) => {
          if (route.request().method() !== "POST") return tried.length === 1 ? route.abort() : route.continue();
          tried.push(route.request().postDataJSON().id);
          if (tried.length > 1) return route.continue();
          await route.fetch();
          return route.abort();
        });
        await change.press("Enter");
        const failure = chatOf(page).getByRole("alert").filter({ hasText: "No se pudo confirmar el envío" });
        await failure.waitFor();
        await expect.poll(async () => (await messagesOf(page, id)).length, { message: issue }).toBe(1);
        if (recovery === "actualizar") {
          const refresh = chatOf(page).getByRole("button", { name: "Actualizar conversación" });
          await refresh.waitFor();
          await page.unroute(`**/api/preproduction/scripts/${id}/chat`);
          await refresh.press("Enter");
        } else {
          await change.press("Enter");
        }
        await failure.waitFor({ state: "detached" });
        const [asked, ...others] = await messagesOf(page, id);
        expect(tried, `${issue}`).toEqual(recovery === "actualizar" ? [asked.id] : [asked.id, asked.id]);
        expect(others, `${issue}`).toEqual([]);
        expect(asked, `${issue}`).toMatchObject({
          text: "Proponeme el cambio que pide esta observación de la lectura. Motivo de vendiste. Cambio de vendiste.",
          quote: "vendiste",
          place: { field: "body-2" },
        });
        expect(await message.inputValue(), `${issue}`).toBe("Algo que estaba escribiendo");
        expect(await focused(page), `${issue}`).toBe(
          recovery === "reintentar" ? "Proponer el cambio" : "Tu mensaje para Faro",
        );

        const before = await textsOf(page, id);
        const answered = await page.request.post(`${scriptPath(id)}/chat/reply`, {
          data: {
            answers: asked.id,
            message: "Digo lo que se vio.",
            replace: [{ message: asked.id, text: "te contestaron" }],
          },
          headers: asClaude,
        });
        expect(answered.status(), `${issue}`).toBe(200);
        expect(await textsOf(page, id), `${issue}`).toEqual(before);
        await chatOf(page).getByRole("button", { name: "Ver el cambio" }).click({ timeout: 15_000 });
        const versions = page.getByRole("dialog", { name: "Versiones" });
        await versions.getByRole("button", { name: "Ver cómo queda" }).click();
        await versions.getByRole("button", { name: /^Guardar/ }).click();
        const accepted = before.map((text) => text.replace("vendiste", "te contestaron"));
        await expect.poll(() => textsOf(page, id), { message: issue }).toEqual(accepted);
        // what was accepted is another version: nobody read it
        const verdicts = async () => (await verdictsOf(page, id)).versions.map((version) => !!version.verdict);
        expect(await verdicts(), `${issue}`).toEqual([false, false]);
        await versions.getByRole("button", { name: /Deshacer/ }).click();
        await versions.getByRole("button", { name: /^Guardar/ }).click();
        await expect.poll(() => textsOf(page, id), { message: issue }).toEqual(before);
      } finally {
        await browser.close();
      }
    },
    120_000,
  );

  it.each([
    [320, 700],
    [1280, 800],
  ])(
    "a %i px, un informe tardío abre la versión que leyó y no aprueba la nueva",
    async (width, height) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height } });
        const id = `20261230-3${tag}${String(width).padStart(4, "0")}`;
        const read = await newScript(page, id);
        await open(page, id);
        // the person keeps writing while someone reads what they had
        const second = page.getByRole("textbox", { name: "Línea 2", exact: true });
        await second.press("Control+End");
        await page.keyboard.type(" Mirá.");
        await second.blur();
        await expect.poll(async () => (await textsOf(page, id))[3], { message: issue }).toMatch(/Mirá\.$/);
        const approving = FOUND.filter(({ kind }) => kind !== "error");
        const late = note("B2", "editorial", "Mandaste el mensaje");
        expect(await sendReading(page, id, read, [...approving, late]), `${issue}`).toMatchObject({ late: true });
        await page.reload();
        await verdictOf(page).press("Enter", { timeout: 30_000 });
        expect(await verdictOf(page).textContent(), `${issue}`).toBe("Borrador · cambió el desarrollo desde la V1");
        expect(await page.getByText("Versión aprobada").count(), `${issue}`).toBe(0);
        await page.getByText(/Nadie leyó esta versión\./).waitFor();
        await shoot(page, `late-${width}`);

        const versions = page.getByRole("dialog", { name: "Versiones" });
        const waitForDialogAnimation = () =>
          versions.evaluate(async (dialog) => {
            await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
          });
        const line = rest(page).getByRole("button", { name: "Línea 2: 1 objeción" });
        await line.press("Enter");
        const noted = page.getByText(
          "La lectura de la V1: Motivo de Mandaste el mensaje. Cambio: Cambio de Mandaste el mensaje.",
        );
        await noted.waitFor();
        const row = versions.getByRole("listitem").filter({ has: noted });
        await expect.poll(() => row.evaluate((node) => node === document.activeElement), { message: issue }).toBe(true);
        expect(await row.textContent(), `${issue}`).toContain("Mandaste el mensaje y vendiste. Mirá.");
        await waitForDialogAnimation();
        await expect.poll(() => inViewWithoutScrolling(noted), { message: issue }).toMatchObject({ inView: true });
        await shoot(page, `version-${width}`);
        await page.keyboard.press("Escape");
        await versions.waitFor({ state: "detached" });

        // a phrase that did not change is not left folded
        await first(page).getByRole("button", { name: "Gancho" }).press("Enter");
        const hook = versions.getByText(/^La lectura de la V1: Motivo de la última planilla/);
        await waitForDialogAnimation();
        await expect.poll(() => inViewWithoutScrolling(hook), { message: issue }).toMatchObject({ inView: true });
        await page.keyboard.press("Escape");
        await versions.waitFor({ state: "detached" });
        await page.getByRole("button", { name: "Ver qué cambió desde la V1" }).first().press("Enter");
        await versions.getByText("1 cambio", { exact: true }).waitFor();
        expect(await versions.getByText(/^La lectura de la V1/).count(), `${issue}`).toBe(0);
        expect(await textsOf(page, id), `${issue}`).toContain("Mandaste el mensaje y vendiste. Mirá.");
        expect(await overflow(page), `${issue}`).toBeLessThanOrEqual(0);
      } finally {
        await browser.close();
      }
    },
    120_000,
  );

  it("lo que no se puede ubicar en las palabras habla de la frase entera, y repetir el pedido no lo duplica", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261230-5${tag}0000`;
      const versions = await newScript(page, id, {
        titulo: "Un texto corto",
        forma: "texto_corto",
        ganchos: [{ dice: "Mirá una, dos y dos." }],
        partes: [{ texto: "Compará la fecha.", pantalla: "Ayer" }],
        descripcion: "Las dos planillas tienen la misma fecha.",
      });
      await sendReading(page, id, versions, [
        note("G", "editorial", "una", { opening: 1 }),
        note("G", "editorial", "dos", { opening: 1 }),
        note("B1", "error", "Ayer", { field: "card" }),
        note("D", "editorial", "misma fecha"),
      ]);
      await open(page, id);
      await verdictOf(page).press("Enter");
      const press = async (reason: string, action: string) =>
        about(page, `Motivo de ${reason}`).getByRole("button", { name: action }).press("Enter");
      const sent = async (count: number) => {
        await expect.poll(async () => (await messagesOf(page, id)).length, { message: issue }).toBe(count);
        const { text, quote, place } = (await messagesOf(page, id)).at(-1);
        return { text, quote, field: place?.field };
      };
      await first(page).getByRole("button", { name: "Línea 1" }).press("Enter");
      await press("Ayer", "Alternativas");
      const request =
        "Dame tres alternativas para este fragmento, para elegir una que resuelva esta observación de la lectura.";
      expect(await sent(1), `${issue}`).toEqual({
        text: `${request} Motivo de Ayer. Cambio de Ayer.`,
        quote: "Ayer",
        field: undefined,
      });
      await press("Ayer", "Alternativas");
      await page.getByText("Ya se lo pediste a Faro.").waitFor();
      expect(await messagesOf(page, id), `${issue}`).toHaveLength(1);
      await press("Ayer", "Responder");
      await page.getByRole("textbox", { name: "Tu respuesta a «Motivo de Ayer.»" }).fill("Es de ayer.");
      await page.keyboard.press("Control+Enter");
      await page.getByText("Tu respuesta: Es de ayer.").waitFor();
      const { comments } = await (await page.request.get(`${app.url}/api/history/scripts/${id}`)).json();
      expect(comments, `${issue}`).toMatchObject([{ quote: "Compará la fecha.", place: { field: "body-1" } }]);

      await first(page).getByRole("button", { name: "Gancho" }).press("Enter");
      await about(page, "Motivo de dos").waitFor();
      expect(
        await about(page, "Motivo de dos").getByLabel("Elegir audio del tramo").count(),
        `${audioIssue} El gancho de un texto corto sin voz no ofrece audio.`,
      ).toBe(0);
      await press("dos", "Proponer el cambio");
      expect(await sent(2), `${issue}`).toMatchObject({ quote: "Mirá una, dos y dos.", field: "hook-1" });
      await press("una", "Proponer el cambio");
      expect(await sent(3), `${issue}`).toMatchObject({ quote: "una", field: "hook-1" });

      await rest(page).getByRole("button", { name: "Descripción: 1 objeción" }).press("Enter");
      const description = about(page, "Motivo de misma fecha");
      await description.waitFor();
      expect(await description.getByRole("button").allTextContents(), `${issue}`).toEqual([
        "Proponer el cambio",
        "Alternativas",
        "Descartar con motivo",
      ]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("sin observaciones no inventa un consejo, y dice qué apertura elegiría quien leyó", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const id = `20261230-4${tag}0000`;
      await sendReading(page, id, await newScript(page, id), [note("B3", "estimate", "la hora")]);
      await open(page, id);
      const verdict = page.getByRole("button", { name: /^Versión aprobada · / });
      await verdict.first().press("Enter");
      await rest(page).getByRole("button", { name: "Línea 3: 1 estimación" }).waitFor();
      expect(await first(page).count(), `${issue}`).toBe(0);
      const extras = page.getByRole("button", { name: "Otro gancho" }).first();
      if ((await extras.getAttribute("aria-expanded")) === "false") await extras.click();
      expect(await verdict.allTextContents(), `${issue}`).toEqual([
        "Versión aprobada · lista para grabar · 8,4 de 10 · leída en la V1",
        "Versión aprobada · lista para grabar · 8,4 de 10 · leída en la V1 · la que elegiría quien leyó",
      ]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
