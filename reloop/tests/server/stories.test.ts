// @vitest-environment node
/**
 * Historias (`/api/stories`): secuencias cortas de pantallas para las historias de Instagram. Cada historia es un
 * documento del bucket (`stories/items/<id>.json`) que `tools/stories.py` y la página leen y escriben por estas rutas.
 * Cubre lo que manda Claude (POST y PUT, la historia entera), lo que manda la página (PATCH con la versión que tenía:
 * 409 si cambió), el guion que acompaña, la papelera y las rutas que no existen.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Sticker = { type: string; prompt: string; options: string[] };
type Frame = {
  id: string;
  visual: string;
  text: string;
  sticker: Sticker;
  media: { id: string; name: string; type: string; bytes: number } | null;
};
type Story = {
  id: string;
  title: string;
  purpose: string;
  kind: string;
  status: string;
  why: string;
  scriptId: string;
  frames: Frame[];
  feedback: { replies: number | null; note: string };
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const HEX_ID = /^[a-f0-9]{12}$/;
const MISSING_STORY = { error: "Esa historia no existe (¿la borraste?)" };
const BEHIND_THE_SCENES = {
  title: "Un día de grabación",
  purpose: "brand",
  frames: [
    { visual: "El escritorio con el micrófono", text: "Hoy grabo" },
    {
      visual: "La pantalla del editor",
      text: "Y esto es lo que armo",
      sticker: { type: "question", prompt: "¿Qué querés ver?" },
    },
    { text: "¿Cuál te gusta más?", sticker: { type: "poll", prompt: "Elegí", options: ["Este", "Aquel"] } },
  ],
};

/** A story the page moved to `status`, then replaced the way `stories.py save --id` does with `sent`. */
async function replacedAfter(status: string, sent: string | undefined) {
  const created = await createStory(reloop);
  const [, moved] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
    json: { status, baseUpdatedAt: created.updatedAt },
  });
  const [httpStatus, replaced] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
    json: { ...BEHIND_THE_SCENES, ...(sent === undefined ? {} : { status: sent }) },
  });
  expect(httpStatus).toBe(200);
  return { moved, replaced };
}

/** Guarda una historia como lo hace Claude (POST) y la devuelve. */
async function createStory(server: TestServer, body: unknown = BEHIND_THE_SCENES): Promise<Story> {
  const [status, created] = await server.json<Story>("POST", "/api/stories", { json: body });
  expect([status, created]).toEqual([200, expect.objectContaining({ id: expect.any(String) })]);
  return created;
}

/** El error que recibe un cuerpo equivocado (400 con el motivo, sin guardar nada). */
async function refusal(method: string, path: string, body: unknown): Promise<string> {
  const [status, answer] = await reloop.json<{ error: string }>(method, path, { json: body });
  expect(status).toBe(400);
  return answer.error;
}

const frame = (fields: Record<string, unknown> = {}) => ({ visual: "Algo que se ve", ...fields });
const oneFrame = (fields: Record<string, unknown> = {}) => ({ title: "Mal", frames: [frame(fields)] });

/** Un guion que existe, para el vínculo `scriptId`. */
async function createScript(server: TestServer, id: string): Promise<void> {
  const [status] = await server.json("PUT", `/api/preproduction/scripts/${id}`, {
    json: {
      titulo: "Un guion",
      ganchos: [{ dice: "Un gancho" }],
      partes: [{ texto: "Una línea." }],
      cierre: "Cierre",
      segundos: 30,
    },
  });
  expect(status).toBe(200);
}

describe("historias", () => {
  it("starts empty", async () => {
    expect(await reloop.json("GET", "/api/stories")).toEqual([200, { stories: [] }]);
  });

  it("creates a story with its defaults and gives every screen a stable id", async () => {
    const created = await createStory(reloop);
    expect(created).toMatchObject({
      title: "Un día de grabación",
      purpose: "brand",
      status: "idea",
      why: "",
      scriptId: "",
      feedback: { replies: null, note: "" },
      publishedAt: "",
    });
    expect(created.id).toMatch(HEX_ID);
    expect(created.createdAt).toMatch(ISO_UTC);
    expect(created.updatedAt).toBe(created.createdAt);
    expect(created.frames.map((each) => each.text)).toEqual([
      "Hoy grabo",
      "Y esto es lo que armo",
      "¿Cuál te gusta más?",
    ]);
    expect(new Set(created.frames.map((each) => each.id)).size).toBe(3);
    for (const each of created.frames) expect(each.id).toMatch(HEX_ID);
    expect(created.frames[0]).toMatchObject({ sticker: { type: "none", prompt: "", options: [] }, media: null });
    expect(created.frames[2]!.sticker).toEqual({ type: "poll", prompt: "Elegí", options: ["Este", "Aquel"] });

    const [status, one] = await reloop.json<Story>("GET", `/api/stories/${created.id}`);
    expect([status, one]).toEqual([200, created]);
    const stored = await reloop.bucket.get(`stories/items/${created.id}.json`);
    expect(await stored!.json<Story>()).toEqual(created);
  });

  it("starts from a screen with nothing written yet", async () => {
    const [status, story] = await reloop.json<Story>("POST", "/api/stories", {
      json: { title: "Historia nueva", frames: [{ visual: "", text: "" }] },
    });
    expect(
      status,
      "ERROR: No se puede empezar una historia en blanco. POR QUÉ: la página tendría que inventarle un texto, que después se publica. CÓMO: revisá cleanFrames en web/src/server/storage/stories.ts.",
    ).toBe(200);
    expect(
      story.frames[0],
      "ERROR: La pantalla en blanco trae algo. POR QUÉ: nadie lo escribió. CÓMO: revisá cleanFrames.",
    ).toMatchObject({ visual: "", text: "" });
  });

  it("gives the screens of a new story ids of its own, even when the body brings some", async () => {
    const original = await createStory(reloop);
    const copy = await createStory(reloop, { title: "Una copia", frames: original.frames });
    const originalIds = new Set(original.frames.map((each) => each.id));
    for (const each of copy.frames) expect(originalIds.has(each.id)).toBe(false);
  });

  it("lists the newest first, and only the ones of a script when asked", async () => {
    await createScript(reloop, "20261208-130000");
    const older = await createStory(reloop, { ...BEHIND_THE_SCENES, title: "Una más vieja" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newer = await createStory(reloop, {
      ...BEHIND_THE_SCENES,
      title: "Una más nueva",
      scriptId: "20261208-130000",
    });
    const [, listed] = await reloop.json<{ stories: Story[] }>("GET", "/api/stories");
    const ids = listed.stories.map((story) => story.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
    const [status, ofScript] = await reloop.json<{ stories: Story[] }>("GET", "/api/stories?scriptId=20261208-130000");
    expect([status, ofScript.stories.map((story) => story.id)]).toEqual([200, [newer.id]]);
    const [, ofNone] = await reloop.json<{ stories: Story[] }>("GET", "/api/stories?scriptId=20261208-999999");
    expect(ofNone.stories).toEqual([]);
  });

  it("cleans the texts: one line for the title and what is seen, lines kept for the screen text", async () => {
    const created = await createStory(reloop, {
      title: `  Con   espacios\n y saltos ${"x".repeat(130)}`,
      why: `Porque   sí\n\n\n\nsegundo párrafo ${"y".repeat(500)}`,
      frames: [
        {
          visual: ` Una \n cosa ${"v".repeat(280)}`,
          text: `Línea uno  \n\n\n\nLínea   dos ${"t".repeat(370)}`,
        },
      ],
    });
    expect(created.title).toBe(`Con espacios y saltos ${"x".repeat(130)}`);
    expect(created.why).toBe(`Porque sí\n\nsegundo párrafo ${"y".repeat(500)}`);
    expect(created.frames[0]!.visual).toBe(`Una cosa ${"v".repeat(280)}`);
    expect(created.frames[0]!.text).toBe(`Línea uno\n\nLínea dos ${"t".repeat(370)}`);
  });

  describe("a text over its limit is refused, never cut", () => {
    const second = (fields: Record<string, unknown>) => ({ title: "Mal", frames: [frame(), frame(fields)] });
    const TOO_LONG: [string, Record<string, unknown>, string][] = [
      ["title", { title: "x".repeat(161), frames: [frame()] }, "El título tiene 161 caracteres y se admiten hasta 160"],
      ["why", { ...second({}), why: "y".repeat(700) }, "El porqué tiene 700 caracteres y se admiten hasta 600"],
      [
        "visual",
        second({ visual: "v".repeat(301) }),
        "La pantalla 2: lo que se ve tiene 301 caracteres y se admiten hasta 300",
      ],
      [
        "text",
        second({ text: "t".repeat(412) }),
        "La pantalla 2: el texto tiene 412 caracteres y se admiten hasta 400",
      ],
      [
        "sticker.prompt",
        second({ sticker: { type: "question", prompt: "p".repeat(121) } }),
        "La pantalla 2: el texto del sticker tiene 121 caracteres y se admiten hasta 120",
      ],
      [
        "an option of the poll",
        second({ sticker: { type: "poll", prompt: "¿Cuál?", options: ["Sí", "o".repeat(41)] } }),
        "La pantalla 2: la opción 2 del sticker tiene 41 caracteres y se admiten hasta 40",
      ],
    ];

    it.each(TOO_LONG)(
      "%s: says where, how long it is and how much goes, and saves nothing",
      async (_, body, message) => {
        const before = await reloop.json<{ stories: Story[] }>("GET", "/api/stories");
        expect(
          await refusal("POST", "/api/stories", body),
          "ERROR: el servidor no rechazó un texto largo de una historia. POR QUÉ: cortarlo en silencio le hace perder texto a la persona. CÓMO: withinLimit en web/src/server/storage/stories.ts.",
        ).toContain(message);
        expect(await reloop.json("GET", "/api/stories")).toEqual(before);

        const created = await createStory(reloop);
        expect(await refusal("PUT", `/api/stories/${created.id}`, body)).toContain(message);
        expect(
          await refusal("PATCH", `/api/stories/${created.id}`, { ...body, baseUpdatedAt: created.updatedAt }),
        ).toContain(message);
        expect(await reloop.json("GET", `/api/stories/${created.id}`)).toEqual([200, created]);
      },
    );

    it("the person's note too, and what she had written stays", async () => {
      const created = await createStory(reloop);
      const [, noted] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { feedback: { note: "n".repeat(1000) }, baseUpdatedAt: created.updatedAt },
      });
      expect(noted.feedback.note).toBe("n".repeat(1000));
      expect(
        await refusal("PATCH", `/api/stories/${created.id}`, {
          feedback: { note: "n".repeat(1001) },
          baseUpdatedAt: noted.updatedAt,
        }),
      ).toContain("La nota tiene 1001 caracteres y se admiten hasta 1000");
      expect(await reloop.json("GET", `/api/stories/${created.id}`)).toEqual([200, noted]);
    });

    it("measures the clean text: the spaces that go away do not count", async () => {
      const created = await createStory(reloop, {
        title: `  ${"x ".repeat(80)}   `,
        frames: [frame({ text: `\n\n${"t".repeat(200)}${" ".repeat(300)}${"t".repeat(199)}\n\n` })],
      });
      expect(created.title.length).toBe(159);
      expect(created.frames[0]!.text.length).toBe(400);
    });

    it("counts an emoji as two, like tools/stories.py", async () => {
      const created = await createStory(reloop, { title: "😀".repeat(80), frames: [frame()] });
      expect(created.title).toBe("😀".repeat(80));
      expect(await refusal("POST", "/api/stories", { title: "😀".repeat(81), frames: [frame()] })).toContain(
        "El título tiene 162 caracteres y se admiten hasta 160",
      );
    });
  });

  describe("what Claude sends is checked, and a wrong value says which goes", () => {
    it.each([
      [{ title: "", frames: [frame()] }, "«title» es obligatorio"],
      [{ title: 5, frames: [frame()] }, "«title» es obligatorio"],
      [
        { title: "Mal", purpose: "vender", frames: [frame()] },
        "«purpose» dice «vender», que no es un valor válido; usá uno de estos: brand, show, sell",
      ],
      [
        { title: "Mal", status: "hecha", frames: [frame()] },
        "«status» dice «hecha», que no es un valor válido; usá uno de estos: idea, ready, published, discarded",
      ],
      [{ title: "Mal", why: ["x"], frames: [frame()] }, "«why» tiene que ser un texto"],
      [{ title: "Mal", scriptId: 5, frames: [frame()] }, "«scriptId» dice «5», que no es un id de guion"],
      [
        { title: "Mal", scriptId: "mi-guion", frames: [frame()] },
        "«scriptId» dice «mi-guion», que no es un id de guion",
      ],
      [{ title: "Mal" }, "«frames» tiene que ser una lista de pantallas"],
      [{ title: "Mal", frames: [] }, "La historia necesita al menos una pantalla"],
      [{ title: "Mal", frames: [frame(), "dos"] }, "La pantalla 2 tiene que ser un objeto"],
      [oneFrame({ visual: 5 }), "La pantalla 1: «visual» tiene que ser un texto"],
      [oneFrame({ text: ["x"] }), "La pantalla 1: «text» tiene que ser un texto"],
      [oneFrame({ sticker: "poll" }), "La pantalla 1: «sticker» tiene que ser un objeto con «type»"],
      [
        oneFrame({ sticker: { type: "emoji" } }),
        "La pantalla 1: «sticker.type» dice «emoji», que no es un valor válido; usá uno de estos: none, poll, question, reply, link",
      ],
      [
        oneFrame({ sticker: { type: "poll", prompt: "", options: ["Sí", "No"] } }),
        "La pantalla 1: el sticker «poll» necesita «prompt»",
      ],
      [oneFrame({ sticker: { type: "question" } }), "La pantalla 1: el sticker «question» necesita «prompt»"],
      [oneFrame({ sticker: { type: "link", prompt: " " } }), "La pantalla 1: el sticker «link» necesita «prompt»"],
      [
        oneFrame({ sticker: { type: "poll", prompt: "¿?", options: ["Sí"] } }),
        "La pantalla 1: el sticker «poll» lleva de 2 a 4 opciones y tiene 1",
      ],
      [
        oneFrame({ sticker: { type: "poll", prompt: "¿?", options: ["a", "b", "c", "d", "e"] } }),
        "La pantalla 1: el sticker «poll» lleva de 2 a 4 opciones y tiene 5",
      ],
      [
        oneFrame({ sticker: { type: "poll", prompt: "¿?", options: ["a", 5] } }),
        "La pantalla 1: «sticker.options» tiene que ser una lista de textos",
      ],
      [
        oneFrame({ sticker: { type: "poll", prompt: "¿?", options: ["a", " "] } }),
        "La pantalla 1: el sticker «poll» lleva de 2 a 4 opciones y tiene 1",
      ],
      [
        oneFrame({ sticker: { type: "question", prompt: "¿?", options: ["a", "b"] } }),
        "La pantalla 1: solo el sticker «poll» lleva opciones",
      ],
      [oneFrame({ sticker: { type: "none", prompt: "algo" } }), "La pantalla 1: el sticker «none» no lleva «prompt»"],
      [
        oneFrame({ media: "foto.png" }),
        "La pantalla 1: «media» tiene que ser un objeto con el «id» del archivo subido, o null",
      ],
      [oneFrame({ media: { id: "corto" } }), "La pantalla 1: «media.id» dice «corto», que no es un id de archivo"],
    ])("%j → %s", async (body, message) => {
      expect(await refusal("POST", "/api/stories", body)).toContain(message);
      expect(
        (await reloop.json<{ stories: Story[] }>("GET", "/api/stories"))[1].stories.map((s) => s.title),
      ).not.toContain("Mal");
    });

    it("refuses a body that is not an object, a body that is not JSON and more than 10 screens", async () => {
      expect(await refusal("POST", "/api/stories", ["una historia"])).toContain(
        "Mandá la historia como un objeto JSON",
      );
      const [status, answer] = await reloop.json<{ error: string }>("POST", "/api/stories", { body: "{no es json" });
      expect([status, answer.error]).toEqual([400, expect.stringContaining("Mandá la historia como un objeto JSON")]);
      const tooMany = {
        title: "Larga",
        frames: Array.from({ length: 11 }, (_, index) => frame({ visual: `Pantalla ${index}` })),
      };
      expect(await refusal("POST", "/api/stories", tooMany)).toContain(
        "La historia tiene 11 pantallas: se admiten hasta 10",
      );
    });

    it("accepts the limits: 10 screens, an empty sticker that means none, a poll of 4 options and a link", async () => {
      const created = await createStory(reloop, {
        title: "x".repeat(160),
        purpose: "",
        frames: [
          ...Array.from({ length: 7 }, (_, index) => frame({ visual: `Pantalla ${index}`, sticker: null })),
          frame({ sticker: { type: "poll", prompt: "¿?", options: ["a", "b", "c", "d"] } }),
          frame({ sticker: { type: "link", prompt: "Mirá acá" } }),
          frame({ sticker: { type: "reply", prompt: "Contestame" } }),
        ],
      });
      expect(created.frames).toHaveLength(10);
      expect(created.frames[0]!.sticker).toEqual({ type: "none", prompt: "", options: [] });
      expect(created.purpose).toBe("");
    });

    it("accepts a screen that has only a sticker, or only a text", async () => {
      const created = await createStory(reloop, {
        title: "Sueltas",
        frames: [{ sticker: { type: "question", prompt: "¿Y vos?" } }, { text: "Solo texto" }],
      });
      expect(created.frames).toHaveLength(2);
    });
  });

  describe("the script of a story", () => {
    it("must exist when a story is saved with it, whichever way it is saved", async () => {
      await createScript(reloop, "20261208-140000");
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, scriptId: "20261208-140000" });
      expect(created.scriptId).toBe("20261208-140000");

      const missing = "20261208-999999";
      const refused = async (method: string, path: string, json: unknown) => {
        const [status, answer] = await reloop.json<{ error: string }>(method, path, { json });
        expect(status).toBe(404);
        expect(answer.error).toContain("Ese guion no existe (¿lo borraste?)");
        expect(answer.error).toContain(missing);
      };
      await refused("POST", "/api/stories", { ...BEHIND_THE_SCENES, scriptId: missing });
      await refused("PUT", `/api/stories/${created.id}`, { ...BEHIND_THE_SCENES, scriptId: missing });
      await refused("PATCH", `/api/stories/${created.id}`, { scriptId: missing, baseUpdatedAt: created.updatedAt });
      expect((await reloop.json<Story>("GET", `/api/stories/${created.id}`))[1].scriptId).toBe("20261208-140000");
    });

    it("keeps its link when the script is deleted afterwards (the script keeps nothing, the story points to it)", async () => {
      await createScript(reloop, "20261208-141000");
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, scriptId: "20261208-141000" });
      await reloop.json("POST", "/api/preproduction/delete", { json: { ids: ["20261208-141000"] } });
      const [, one] = await reloop.json<Story>("GET", `/api/stories/${created.id}`);
      expect(one.scriptId).toBe("20261208-141000");
      // a save that does not change it is not refused because the script is gone now
      const [status] = await reloop.json("PATCH", `/api/stories/${created.id}`, {
        json: { title: "Sigue igual", scriptId: "20261208-141000", baseUpdatedAt: created.updatedAt },
      });
      expect(status).toBe(200);
    });

    it("can be taken off with an empty value", async () => {
      await createScript(reloop, "20261208-142000");
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, scriptId: "20261208-142000" });
      const [, loose] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { scriptId: "", baseUpdatedAt: created.updatedAt },
      });
      expect(loose.scriptId).toBe("");
    });
  });

  describe("the group and the kind", () => {
    it("keeps the kind of the group it is in, and starts without one", async () => {
      expect((await createStory(reloop)).kind).toBe("");
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, kind: "behind_scenes" });
      expect([created.purpose, created.kind]).toEqual(["brand", "behind_scenes"]);
    });

    it.each([
      [
        { purpose: "brand", kind: "testimonial" },
        "«kind» dice «testimonial», que no es un valor válido; usá uno de estos: behind_scenes, daily_life, personal_story, opinion",
      ],
      [
        { purpose: "sell", kind: "nada" },
        "«kind» dice «nada», que no es un valor válido; usá uno de estos: testimonial, method",
      ],
      [
        { kind: "method" },
        "«kind» dice «method», pero la historia no tiene «purpose»: el tipo es de un grupo, elegí primero uno (brand, show, sell)",
      ],
      [{ purpose: "sell", kind: 5 }, "«kind» dice «5», que no es un valor válido"],
    ])("refuses a kind that is not of its group, or has no group (%j)", async (fields, message) => {
      expect(await refusal("POST", "/api/stories", { ...oneFrame(), ...fields })).toContain(message);
    });

    it("lets the page change the group and empties the kind that does not go with the new one", async () => {
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, kind: "behind_scenes" });
      const [, sameGroup] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { kind: "opinion", baseUpdatedAt: created.updatedAt },
      });
      expect(sameGroup.kind).toBe("opinion");
      const [status, moved] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { purpose: "sell", baseUpdatedAt: sameGroup.updatedAt },
      });
      expect([status, moved.purpose, moved.kind]).toEqual([200, "sell", ""]);
      const [, withBoth] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { purpose: "show", kind: "client_win", baseUpdatedAt: moved.updatedAt },
      });
      expect([withBoth.purpose, withBoth.kind]).toEqual(["show", "client_win"]);
      expect(
        await refusal("PATCH", `/api/stories/${created.id}`, { kind: "method", baseUpdatedAt: withBoth.updatedAt }),
      ).toContain("«kind» dice «method»");
    });

    it("replaces the kind with the story (Claude sends the whole story)", async () => {
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, kind: "behind_scenes" });
      const [, replaced] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
        json: { ...BEHIND_THE_SCENES, kind: "daily_life" },
      });
      expect(replaced.kind).toBe("daily_life");
    });
  });

  describe("replacing a story (PUT, what `stories.py save --id` does)", () => {
    it("keeps the id of the screens that come with it, gives a new one to the rest, and keeps the creation and the feedback", async () => {
      const created = await createStory(reloop);
      const [, answered] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: {
          status: "published",
          feedback: { replies: 12, note: "La encuesta anduvo" },
          baseUpdatedAt: created.updatedAt,
        },
      });
      const kept = created.frames[0]!;
      const [status, replaced] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
        json: {
          title: "Otro título",
          status: "ready",
          feedback: { replies: 999, note: "Esto lo manda Claude y no se guarda" },
          frames: [{ ...kept, text: "Cambió" }, { visual: "Una nueva" }],
          baseUpdatedAt: answered.updatedAt,
        },
      });
      expect(status).toBe(200);
      expect(replaced.frames[0]!.id).toBe(kept.id);
      expect(replaced.frames[1]!.id).toMatch(HEX_ID);
      expect(replaced.frames[1]!.id).not.toBe(kept.id);
      expect(replaced.createdAt).toBe(created.createdAt);
      expect(replaced.updatedAt > answered.updatedAt).toBe(true);
      expect(replaced.feedback).toEqual({ replies: 12, note: "La encuesta anduvo" });
      expect(replaced.title).toBe("Otro título");
    });

    it("keeps the status the person chose when Claude replaces the story without saying one", async () => {
      const created = await createStory(reloop);
      const [, published] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { status: "published", baseUpdatedAt: created.updatedAt },
      });
      const [status, replaced] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
        json: { title: "Otra vuelta", frames: [{ visual: "uno" }] },
      });
      expect(status).toBe(200);
      expect([replaced.status, replaced.publishedAt]).toEqual(["published", published.publishedAt]);
    });

    describe("the status when Claude replaces a story (publishing and discarding are the person's)", () => {
      it.each([
        ["published", "idea"],
        ["published", "ready"],
        ["published", "discarded"],
        ["discarded", "idea"],
        ["discarded", "published"],
      ])("leaves a %s story as it is when the replacement says %s, with its publishedAt", async (status, sent) => {
        const { moved, replaced } = await replacedAfter(status, sent);
        expect([replaced.status, replaced.publishedAt]).toEqual([status, moved.publishedAt]);
      });

      it.each([
        ["idea", "published"],
        ["ready", "discarded"],
      ])("does not publish or discard a %s story when the replacement says %s", async (status, sent) => {
        const { replaced } = await replacedAfter(status, sent);
        expect([replaced.status, replaced.publishedAt]).toEqual([status, ""]);
      });

      it.each([
        ["idea", "ready"],
        ["ready", "idea"],
      ])("lets Claude move a %s story to %s", async (status, sent) => {
        const { replaced } = await replacedAfter(status, sent);
        expect(replaced.status).toBe(sent);
      });
    });

    it.each([
      [{ id: "no-es-un-id", visual: "uno" }, "La pantalla 1: «id» dice «no-es-un-id», que no es un id de pantalla"],
      [
        [
          { id: "aaaaaaaaaaaa", visual: "uno" },
          { id: "aaaaaaaaaaaa", visual: "dos" },
        ],
        "Las pantallas 1 y 2 tienen el mismo id",
      ],
    ])(
      "refuses a screen id that is not one, or that comes twice, and changes nothing (%j)",
      async (frames, message) => {
        const created = await createStory(reloop);
        const sent = { title: "Mal", frames: Array.isArray(frames) ? frames : [frames] };
        expect(await refusal("PUT", `/api/stories/${created.id}`, sent)).toContain(message);
        expect((await reloop.json<Story>("GET", `/api/stories/${created.id}`))[1]).toEqual(created);
      },
    );

    it("does not create: a story that is not there answers 404, a wrong body 400 and nothing changes", async () => {
      expect(await reloop.json("PUT", "/api/stories/000000000000", { json: BEHIND_THE_SCENES })).toEqual([
        404,
        MISSING_STORY,
      ]);
      const created = await createStory(reloop);
      expect(await refusal("PUT", `/api/stories/${created.id}`, { title: "", frames: [frame()] })).toContain(
        "«title» es obligatorio",
      );
      expect((await reloop.json<Story>("GET", `/api/stories/${created.id}`))[1]).toEqual(created);
    });

    it("refuses with 409 a story edited after the version Claude read, and says which is the current one", async () => {
      const created = await createStory(reloop);
      const [, edited] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { title: "Lo cambió la página", baseUpdatedAt: created.updatedAt },
      });
      const [status, conflict] = await reloop.json<{ error: string; conflict: boolean; story: Story }>(
        "PUT",
        `/api/stories/${created.id}`,
        {
          json: { ...BEHIND_THE_SCENES, baseUpdatedAt: created.updatedAt },
        },
      );
      expect(status).toBe(409);
      expect(conflict.conflict).toBe(true);
      expect(conflict.story).toEqual(edited);
      const [saved] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
        json: { ...BEHIND_THE_SCENES, baseUpdatedAt: edited.updatedAt },
      });
      expect(saved).toBe(200);
    });
  });

  describe("what the page changes (PATCH with the version it had)", () => {
    it("changes only what it sends, keeps the rest and moves updatedAt forward", async () => {
      const created = await createStory(reloop);
      const [status, edited] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { why: "Porque muestra el detrás de escena", baseUpdatedAt: created.updatedAt },
      });
      expect(status).toBe(200);
      expect(edited).toEqual({ ...created, why: "Porque muestra el detrás de escena", updatedAt: edited.updatedAt });
      expect(edited.updatedAt > created.updatedAt).toBe(true);
    });

    it("saves the whole list of screens: order, a removed one, an added one and the sticker of each", async () => {
      const created = await createStory(reloop);
      const [first, second, third] = created.frames as [Frame, Frame, Frame];
      const [status, edited] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: {
          frames: [
            third,
            { ...first, sticker: { type: "link", prompt: "Mirá el video", options: [] } },
            { id: "abcdefabcdef", visual: "Nueva" },
          ],
          baseUpdatedAt: created.updatedAt,
        },
      });
      expect(status).toBe(200);
      expect(edited.frames.map((each) => each.id)).toEqual([third.id, first.id, "abcdefabcdef"]);
      expect(edited.frames.map((each) => each.id)).not.toContain(second.id);
      expect(edited.frames[1]!.sticker).toEqual({ type: "link", prompt: "Mirá el video", options: [] });
    });

    it("saves the feedback the person writes (replies and note), each part on its own", async () => {
      const created = await createStory(reloop);
      const [, withReplies] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { feedback: { replies: 7 }, baseUpdatedAt: created.updatedAt },
      });
      expect(withReplies.feedback).toEqual({ replies: 7, note: "" });
      const [, withNote] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: {
          feedback: { note: `  La encuesta anduvo, el link no ${"n".repeat(900)}  ` },
          baseUpdatedAt: withReplies.updatedAt,
        },
      });
      expect(withNote.feedback.replies).toBe(7);
      expect(withNote.feedback.note).toBe(`La encuesta anduvo, el link no ${"n".repeat(900)}`);
      const [, cleared] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { feedback: { replies: null }, baseUpdatedAt: withNote.updatedAt },
      });
      expect(cleared.feedback.replies).toBeNull();
    });

    it.each([
      [{ feedback: { replies: -1 } }, "«feedback.replies» tiene que ser un número entero de 0 en adelante, o null"],
      [{ feedback: { replies: 2.5 } }, "«feedback.replies» tiene que ser un número entero de 0 en adelante, o null"],
      [
        { feedback: { replies: "muchas" } },
        "«feedback.replies» tiene que ser un número entero de 0 en adelante, o null",
      ],
      [{ feedback: { note: 5 } }, "«feedback.note» tiene que ser un texto"],
      [{ feedback: "bien" }, "«feedback» tiene que ser un objeto con «replies» y «note»"],
    ])("refuses a feedback like %j", async (changes, message) => {
      const created = await createStory(reloop);
      expect(
        await refusal("PATCH", `/api/stories/${created.id}`, { ...changes, baseUpdatedAt: created.updatedAt }),
      ).toContain(message);
    });

    it("asks for the version it had: without baseUpdatedAt nothing is saved", async () => {
      const created = await createStory(reloop);
      const [status, answer] = await reloop.json<{ error: string }>("PATCH", `/api/stories/${created.id}`, {
        json: { title: "Sin versión" },
      });
      expect([status, answer.error]).toEqual([400, expect.stringContaining("Falta «baseUpdatedAt»")]);
      expect((await reloop.json<Story>("GET", `/api/stories/${created.id}`))[1].title).toBe("Un día de grabación");
    });

    it("refuses with 409 when Claude saved in between, and shows the story as it is now", async () => {
      const created = await createStory(reloop);
      const [, byClaude] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
        json: { ...BEHIND_THE_SCENES, title: "La cambió Claude" },
      });
      const [status, conflict] = await reloop.json<{ error: string; conflict: boolean; story: Story }>(
        "PATCH",
        `/api/stories/${created.id}`,
        {
          json: { title: "La cambió la página", baseUpdatedAt: created.updatedAt },
        },
      );
      expect(status).toBe(409);
      expect(conflict).toMatchObject({ conflict: true, story: byClaude });
      expect(conflict.error).toContain("La historia cambió mientras la editabas");
    });

    it("lets only one of the saves that start from the same version win, even if they arrive together", async () => {
      const created = await createStory(reloop);
      const answers = await Promise.all(
        ["Uno", "Dos", "Tres"].map((title) =>
          reloop.json("PATCH", `/api/stories/${created.id}`, { json: { title, baseUpdatedAt: created.updatedAt } }),
        ),
      );
      expect(answers.map(([status]) => status).sort()).toEqual([200, 409, 409]);
    });

    it("refuses a wrong value (400) and a story that is not there (404)", async () => {
      const created = await createStory(reloop);
      const base = created.updatedAt;
      expect(await refusal("PATCH", `/api/stories/${created.id}`, { title: " ", baseUpdatedAt: base })).toContain(
        "«title» es obligatorio",
      );
      expect(await refusal("PATCH", `/api/stories/${created.id}`, { frames: [], baseUpdatedAt: base })).toContain(
        "al menos una pantalla",
      );
      expect(await refusal("PATCH", `/api/stories/${created.id}`, { status: "x", baseUpdatedAt: base })).toContain(
        "«status» dice «x»",
      );
      expect(await refusal("PATCH", `/api/stories/${created.id}`, { title: "Ok", baseUpdatedAt: 5 })).toContain(
        "«baseUpdatedAt» tiene que ser el «updatedAt» de la historia",
      );
      expect(
        await reloop.json("PATCH", "/api/stories/000000000000", { json: { title: "x", baseUpdatedAt: base } }),
      ).toEqual([404, MISSING_STORY]);
    });

    it("moves updatedAt forward on every save, even two in the same millisecond", async () => {
      let story = await createStory(reloop);
      const seen: string[] = [story.updatedAt];
      for (let round = 0; round < 5; round++) {
        const [, next] = await reloop.json<Story>("PATCH", `/api/stories/${story.id}`, {
          json: { why: `Vuelta ${round}`, baseUpdatedAt: story.updatedAt },
        });
        seen.push(next.updatedAt);
        story = next;
      }
      expect([...seen].sort()).toEqual(seen);
      expect(new Set(seen).size).toBe(seen.length);
    });
  });

  describe("publishing", () => {
    it("stamps publishedAt when the story becomes published, keeps it while it stays, and empties it when it stops being", async () => {
      const created = await createStory(reloop);
      const [, published] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { status: "published", baseUpdatedAt: created.updatedAt },
      });
      expect(published.publishedAt).toMatch(ISO_UTC);
      const [, retitled] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { title: "Otro", baseUpdatedAt: published.updatedAt },
      });
      expect(retitled.publishedAt).toBe(published.publishedAt);
      const [, replaced] = await reloop.json<Story>("PUT", `/api/stories/${created.id}`, {
        json: { ...BEHIND_THE_SCENES, status: "published", baseUpdatedAt: retitled.updatedAt },
      });
      expect(replaced.publishedAt).toBe(published.publishedAt);
      const [, discarded] = await reloop.json<Story>("PATCH", `/api/stories/${created.id}`, {
        json: { status: "discarded", baseUpdatedAt: replaced.updatedAt },
      });
      expect(discarded.publishedAt).toBe("");
      expect(discarded.status).toBe("discarded");
    });

    it("stamps publishedAt on a story that is saved as published from the start", async () => {
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, status: "published" });
      expect(created.publishedAt).toBe(created.createdAt);
    });

    it("never takes the feedback from a new story: it is the person's", async () => {
      const created = await createStory(reloop, { ...BEHIND_THE_SCENES, feedback: { replies: 50, note: "inventado" } });
      expect(created.feedback).toEqual({ replies: null, note: "" });
    });
  });

  describe("the trash", () => {
    it("takes a story out of the list and gives it back as it was", async () => {
      const created = await createStory(reloop);
      expect(await reloop.json("DELETE", `/api/stories/${created.id}`)).toEqual([200, { ok: true, id: created.id }]);
      expect((await reloop.json("GET", `/api/stories/${created.id}`))[0]).toBe(404);
      const [, listed] = await reloop.json<{ stories: Story[] }>("GET", "/api/stories");
      expect(listed.stories.map((story) => story.id)).not.toContain(created.id);
      expect(await reloop.bucket.get(`stories/trash/${created.id}.json`)).not.toBeNull();
      const [status, restored] = await reloop.json<Story>("POST", `/api/stories/${created.id}/restore`);
      expect([status, restored]).toEqual([200, created]);
      expect(await reloop.bucket.get(`stories/trash/${created.id}.json`)).toBeNull();
    });

    it("answers 404 for a story that is not there and for one that is not in the trash", async () => {
      expect(await reloop.json("DELETE", "/api/stories/000000000000")).toEqual([404, MISSING_STORY]);
      const created = await createStory(reloop);
      const [status, answer] = await reloop.json<{ error: string }>("POST", `/api/stories/${created.id}/restore`);
      expect([status, answer.error]).toEqual([404, "Esa historia no está en la papelera"]);
    });

    it("does not bring one back over a live story with the same id", async () => {
      const created = await createStory(reloop);
      await reloop.json("DELETE", `/api/stories/${created.id}`);
      await reloop.bucket.put(`stories/items/${created.id}.json`, JSON.stringify({ ...created, title: "Otra" }));
      expect((await reloop.json("POST", `/api/stories/${created.id}/restore`))[0]).toBe(409);
    });

    it("empties what has been in the trash for more than 7 days when something else is deleted", async () => {
      const old = await createStory(reloop);
      await reloop.json("DELETE", `/api/stories/${old.id}`);
      const trashed = await (await reloop.bucket.get(`stories/trash/${old.id}.json`))!.json<Story>();
      await reloop.bucket.put(
        `stories/trash/${old.id}.json`,
        JSON.stringify({ ...trashed, deletedAt: "2026-01-01T00:00:00.000Z" }),
      );
      const other = await createStory(reloop);
      await reloop.json("DELETE", `/api/stories/${other.id}`);
      expect(await reloop.bucket.get(`stories/trash/${old.id}.json`)).toBeNull();
      expect(await reloop.bucket.get(`stories/trash/${other.id}.json`)).not.toBeNull();
    });
  });

  it("answers 404 for an id that is not one or a route that does not exist, and only the owner on this computer gets in", async () => {
    expect((await reloop.json("GET", "/api/stories/no-es-un-id"))[0]).toBe(404);
    expect((await reloop.json("GET", "/api/stories/aaaaaaaaaaaa/nada"))[0]).toBe(404);
    const [status] = await online.json("GET", "/api/stories");
    expect([401, 403, 404]).toContain(status);
  });
});
