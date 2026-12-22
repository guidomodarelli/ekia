// @vitest-environment node
/**
 * Series (`/api/series`): several reels connected by a topic, one per day. Each series is a document of the bucket
 * (`series/items/<id>.json`) that `tools/series.py` and the page read and write through these routes. Covers what Claude
 * sends (POST and PUT, the whole series), what the page sends (PATCH with the version it had: a 409 when the series
 * changed meanwhile), the trash, and the link of a script to its episode (`episodio_id`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { editedSeries, editSeries, replacedSeries, trashSeries } from "../../web/src/server/storage/series.ts";
import { startTestServer, type BucketAccess, type TestServer } from "./server-harness.ts";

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

type Episode = { id: string; topic: string; date: string; intent: string; shape: string };
type Series = {
  id: string;
  title: string;
  description: string;
  episodes: Episode[];
  createdAt: string;
  updatedAt: string;
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const HEX_ID = /^[a-f0-9]{12}$/;
const MISSING_SERIES = { error: "Esa serie no existe (¿la borraste?)" };
const OBJECTIONS = {
  title: "Objeciones de los clientes",
  episodes: [{ topic: "«Es caro»" }, { topic: "«No tengo tiempo»" }, { topic: "«Ya probé y no me sirvió»" }],
};

/** Saves a series as Claude does (POST) and returns it. */
async function createSeries(server: TestServer, body: unknown = OBJECTIONS): Promise<Series> {
  const [status, created] = await server.json<Series>("POST", "/api/series", { json: body });
  expect([status, created]).toEqual([200, expect.objectContaining({ id: expect.any(String) })]);
  return created;
}

/** The error a wrong body gets (400 with the reason, nothing saved). */
async function refusal(method: string, path: string, body: unknown): Promise<string> {
  const [status, answer] = await reloop.json<{ error: string }>(method, path, { json: body });
  expect(status).toBe(400);
  return answer.error;
}

describe("series", () => {
  it("starts empty", async () => {
    expect(await reloop.json("GET", "/api/series")).toEqual([200, { series: [] }]);
  });

  it("keeps the goal and its deadline, which the page can correct or empty", async () => {
    type WithGoal = Series & { goal?: string; deadline?: string };
    const created = (await createSeries(reloop, {
      ...OBJECTIONS,
      goal: "  Conseguir 10   clientes ",
      deadline: "2027-01-31",
    })) as WithGoal;
    expect([created.goal, created.deadline]).toEqual(["Conseguir 10 clientes", "2027-01-31"]);
    const [status, edited] = await reloop.json<WithGoal>("PATCH", `/api/series/${created.id}`, {
      json: { goal: "Conseguir 5 clientes", deadline: "", baseUpdatedAt: created.updatedAt },
    });
    expect([status, edited.goal, edited.deadline, edited.title]).toEqual([
      200,
      "Conseguir 5 clientes",
      "",
      OBJECTIONS.title,
    ]);
    await reloop.json("DELETE", `/api/series/${created.id}`);
  });

  it("gives the episodes of a new series ids of its own, even when the body brings some", async () => {
    const original = await createSeries(reloop);
    // a «show --json» saved without --id: the same episodes with their ids, as a new series
    const copy = await createSeries(reloop, { title: "Una copia", episodes: original.episodes });
    expect(copy.episodes.map((episode) => episode.topic)).toEqual(original.episodes.map((episode) => episode.topic));
    const originalIds = new Set(original.episodes.map((episode) => episode.id));
    for (const episode of copy.episodes) {
      expect(episode.id).toMatch(HEX_ID);
      expect(originalIds.has(episode.id)).toBe(false);
    }
    expect(new Set(copy.episodes.map((episode) => episode.id)).size).toBe(copy.episodes.length);

    // replacing a series does keep the ids it brings (a script remembers its episode by them)
    const [status, replaced] = await reloop.json<Series>("PUT", `/api/series/${original.id}`, {
      json: { title: original.title, episodes: original.episodes },
    });
    expect([status, replaced.episodes.map((episode) => episode.id)]).toEqual([
      200,
      original.episodes.map((episode) => episode.id),
    ]);
  });

  it("creates a series with its defaults and gives every episode a stable id", async () => {
    const created = await createSeries(reloop);
    expect(created).toMatchObject({ title: "Objeciones de los clientes", description: "" });
    expect(created.id).toMatch(HEX_ID);
    expect(created.createdAt).toMatch(ISO_UTC);
    expect(created.updatedAt).toBe(created.createdAt);
    expect(created.episodes.map((episode) => episode.topic)).toEqual([
      "«Es caro»",
      "«No tengo tiempo»",
      "«Ya probé y no me sirvió»",
    ]);
    expect(created.episodes[0]).toMatchObject({ date: "", intent: "", shape: "" });
    expect(new Set(created.episodes.map((episode) => episode.id)).size).toBe(3);
    for (const episode of created.episodes) expect(episode.id).toMatch(HEX_ID);

    const [status, one] = await reloop.json<Series>("GET", `/api/series/${created.id}`);
    expect([status, one]).toEqual([200, created]);
    const stored = await reloop.bucket.get(`series/items/${created.id}.json`);
    expect(await stored!.json<Series>()).toEqual(created);
  });

  it("lists the newest series first", async () => {
    const older = await createSeries(reloop, { title: "Una más vieja", episodes: [{ topic: "Tema" }] });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newer = await createSeries(reloop, { title: "Una más nueva", episodes: [{ topic: "Tema" }] });
    const [, listed] = await reloop.json<{ series: Series[] }>("GET", "/api/series");
    const ids = listed.series.map((series) => series.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
  });

  it("puts one episode per day from the start date on the episodes that have no date", async () => {
    const created = await createSeries(reloop, {
      title: "Tres días",
      startDate: "2026-12-30",
      episodes: [{ topic: "Uno" }, { topic: "Dos", date: "2027-02-01" }, { topic: "Tres" }],
    });
    // the day is the episode's position: a date it already had stays, the others follow the calendar (year change included)
    expect(created.episodes.map((episode) => episode.date)).toEqual(["2026-12-30", "2027-02-01", "2027-01-01"]);
    expect("startDate" in created).toBe(false);
  });

  it("keeps the intention and the format of each episode when they are on the lists", async () => {
    const created = await createSeries(reloop, {
      title: "Con decisiones",
      episodes: [
        { topic: "Uno", intent: "vender", shape: "objecion" },
        { topic: "Dos", intent: null, shape: "" },
      ],
    });
    expect(created.episodes.map((episode) => [episode.intent, episode.shape])).toEqual([
      ["vender", "objecion"],
      ["", ""],
    ]);
  });

  it("cleans the texts: one line, trimmed, and the description keeps its lines", async () => {
    const created = await createSeries(reloop, {
      title: `  Con   espacios\n y saltos ${"x".repeat(130)}`,
      description: "  Para  el equipo\n\nde ventas  ",
      episodes: [{ topic: `  Un tema\n largo ${"y".repeat(280)}  ` }],
    });
    expect(created.title).toBe(`Con espacios y saltos ${"x".repeat(130)}`);
    expect(created.description).toBe("Para el equipo\n\nde ventas");
    expect(created.episodes[0]!.topic).toBe(`Un tema largo ${"y".repeat(280)}`);
  });

  describe("a text over its limit is refused, never cut", () => {
    it.each<[string, Record<string, unknown>, string]>([
      [
        "title",
        { title: "x".repeat(180), episodes: [{ topic: "a" }] },
        "El título tiene 180 caracteres y se admiten hasta 160: acortá el texto",
      ],
      [
        "description",
        { title: "Mal", description: "d".repeat(2001), episodes: [{ topic: "a" }] },
        "La descripción tiene 2001 caracteres y se admiten hasta 2000: acortá el texto",
      ],
      [
        "topic",
        { title: "Mal", episodes: [{ topic: "a" }, { topic: "t".repeat(301) }] },
        "El episodio 2: el tema tiene 301 caracteres y se admiten hasta 300: acortá el texto",
      ],
    ])("%s: says which, how long it is and how much goes, and saves nothing", async (_, body, message) => {
      const before = await reloop.json("GET", "/api/series");
      expect(
        await refusal("POST", "/api/series", body),
        "ERROR: el servidor no rechazó un texto largo de una serie. POR QUÉ: cortarlo en silencio le hace perder texto a la persona. CÓMO: withinLimit (storage/document-text.ts) en storage/series.ts.",
      ).toBe(message);
      expect(await reloop.json("GET", "/api/series")).toEqual(before);

      const created = await createSeries(reloop);
      expect(await refusal("PUT", `/api/series/${created.id}`, body)).toBe(message);
      expect(await refusal("PATCH", `/api/series/${created.id}`, { ...body, baseUpdatedAt: created.updatedAt })).toBe(
        message,
      );
      expect(await reloop.json("GET", `/api/series/${created.id}`)).toEqual([200, created]);
    });
  });

  describe("what Claude sends is checked, and a wrong value says which goes", () => {
    it.each([
      [{ title: "", episodes: [{ topic: "a" }] }, "«title» es obligatorio"],
      [{ title: 5, episodes: [{ topic: "a" }] }, "«title» es obligatorio"],
      [{ title: "Mal", description: ["x"], episodes: [{ topic: "a" }] }, "«description» tiene que ser un texto"],
      [{ title: "Mal", episodes: [{ topic: 5 }] }, "El episodio 1: «topic» es obligatorio"],
      [{ title: "Sin lista" }, "«episodes» tiene que ser una lista"],
      [{ title: "Vacía", episodes: [] }, "La serie necesita al menos un episodio"],
      [{ title: "Mal", episodes: [{ topic: "a" }, "b"] }, "El episodio 2 tiene que ser un objeto"],
      [{ title: "Mal", episodes: [{ topic: "a" }, { topic: "  " }] }, "El episodio 2: «topic» es obligatorio"],
      [
        { title: "Mal", episodes: [{ topic: "a", date: "2026-02-30" }] },
        "El episodio 1: «date» dice «2026-02-30», que no es una fecha válida; usá AAAA-MM-DD",
      ],
      [
        { title: "Mal", episodes: [{ topic: "a", date: "mañana" }] },
        "El episodio 1: «date» dice «mañana», que no es una fecha válida; usá AAAA-MM-DD",
      ],
      [
        { title: "Mal", episodes: [{ topic: "a", intent: "alcance" }] },
        "El episodio 1: «intent» dice «alcance», que no es un valor válido; usá uno de estos: educar, inspirar, entretener, vender",
      ],
      [
        { title: "Mal", episodes: [{ topic: "a" }, { topic: "b", shape: "storytelling" }] },
        "El episodio 2: «shape» dice «storytelling», que no es un valor válido; usá uno de estos: pasos, lista, demo",
      ],
      [
        { title: "Mal", startDate: "2026-13-01", episodes: [{ topic: "a" }] },
        "«startDate» dice «2026-13-01», que no es una fecha válida; usá AAAA-MM-DD",
      ],
    ])("%j → %s", async (body, message) => {
      expect(await refusal("POST", "/api/series", body)).toContain(message);
      expect(
        (await reloop.json<{ series: Series[] }>("GET", "/api/series"))[1].series.map((s) => s.title),
      ).not.toContain("Mal");
    });

    it("refuses a body that is not an object, and more than 100 episodes", async () => {
      expect(await refusal("POST", "/api/series", ["una serie"])).toContain("Mandá la serie como un objeto JSON");
      const tooMany = {
        title: "Larga",
        episodes: Array.from({ length: 101 }, (_, index) => ({ topic: `Tema ${index}` })),
      };
      expect(await refusal("POST", "/api/series", tooMany)).toContain("hasta 100 episodios");
      const [status, answer] = await reloop.json<{ error: string }>("POST", "/api/series", { body: "{no es json" });
      expect([status, answer.error]).toEqual([400, expect.stringContaining("Mandá la serie como un objeto JSON")]);
    });
  });

  describe("replacing a series (PUT, what `series.py save --id` does)", () => {
    it("keeps the id of the episodes that come with it, gives a new one to the rest and keeps the creation", async () => {
      const created = await createSeries(reloop);
      const [first, second] = created.episodes;
      const [status, replaced] = await reloop.json<Series>("PUT", `/api/series/${created.id}`, {
        json: {
          title: "Objeciones, ordenadas",
          description: "Una por día",
          episodes: [
            { id: second!.id, topic: "«No tengo tiempo»", intent: "educar" },
            { id: first!.id, topic: "«Es caro» (mejorado)" },
            { topic: "Un episodio nuevo" },
          ],
        },
      });
      expect(status).toBe(200);
      expect(replaced.id).toBe(created.id);
      expect(replaced.createdAt).toBe(created.createdAt);
      expect(replaced.updatedAt > created.updatedAt).toBe(true);
      expect(replaced.episodes.map((episode) => episode.id).slice(0, 2)).toEqual([second!.id, first!.id]);
      expect(replaced.episodes[2]!.id).toMatch(HEX_ID);
      expect(replaced.episodes[0]!.intent).toBe("educar");
      expect(replaced.description).toBe("Una por día");
    });

    it("refuses an episode id that is not one, or that comes twice, and changes nothing", async () => {
      const created = await createSeries(reloop);
      const same = { id: "aaaaaaaaaaaa", topic: "a" };
      for (const [episodes, message] of [
        [[{ id: "no-es-un-id", topic: "a" }], "El episodio 1: «id» dice «no-es-un-id», que no es un id de episodio"],
        [[same, { ...same, topic: "b" }], "Los episodios 1 y 2 tienen el mismo id"],
      ] as const)
        expect(await refusal("PUT", `/api/series/${created.id}`, { title: "Mal", episodes })).toContain(message);
      expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1]).toEqual(created);
    });

    it("does not create: a series that is not there answers 404, a wrong body 400 and nothing changes", async () => {
      expect(await reloop.json("PUT", "/api/series/000000000000", { json: OBJECTIONS })).toEqual([404, MISSING_SERIES]);
      const created = await createSeries(reloop);
      expect(
        await refusal("PUT", `/api/series/${created.id}`, { title: "Rota", episodes: [{ topic: "a", intent: "x" }] }),
      ).toContain("«intent» dice «x»");
      expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1]).toEqual(created);
    });

    it("refuses with 409 a series edited after the version Claude read, and says which is the current one", async () => {
      const created = await createSeries(reloop);
      const [, edited] = await reloop.json<Series>("PATCH", `/api/series/${created.id}`, {
        json: { title: "Lo cambió la página", baseUpdatedAt: created.updatedAt },
      });
      const [status, conflict] = await reloop.json<{ error: string; conflict: boolean; series: Series }>(
        "PUT",
        `/api/series/${created.id}`,
        { json: { ...OBJECTIONS, baseUpdatedAt: created.updatedAt } },
      );
      expect(status).toBe(409);
      expect(conflict.conflict).toBe(true);
      expect(conflict.series).toEqual(edited);
      expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1].title).toBe("Lo cambió la página");
      // with the version it has now, it saves
      const [saved] = await reloop.json<Series>("PUT", `/api/series/${created.id}`, {
        json: { ...OBJECTIONS, baseUpdatedAt: edited.updatedAt },
      });
      expect(saved).toBe(200);
    });
  });

  describe("what the page changes (PATCH with the version it had)", () => {
    it("changes only what it sends, keeps the episodes it does not send and moves updatedAt forward", async () => {
      const created = await createSeries(reloop);
      const [status, edited] = await reloop.json<Series>("PATCH", `/api/series/${created.id}`, {
        json: { title: "Otro título", baseUpdatedAt: created.updatedAt },
      });
      expect(status).toBe(200);
      expect(edited.title).toBe("Otro título");
      expect(edited.episodes).toEqual(created.episodes);
      expect(edited.updatedAt > created.updatedAt).toBe(true);
    });

    it("saves the whole list of episodes: order, dates, decisions, an added one and a removed one", async () => {
      const created = await createSeries(reloop);
      const [first, second, third] = created.episodes;
      const [status, edited] = await reloop.json<Series>("PATCH", `/api/series/${created.id}`, {
        json: {
          baseUpdatedAt: created.updatedAt,
          episodes: [
            { ...third!, date: "2026-12-10", intent: "vender", shape: "objecion" },
            { ...first!, date: "2026-12-11" },
            { topic: "Uno nuevo", date: "2026-12-12" },
          ],
        },
      });
      expect(status).toBe(200);
      expect(edited.episodes.map((episode) => [episode.topic, episode.date, episode.intent, episode.shape])).toEqual([
        ["«Ya probé y no me sirvió»", "2026-12-10", "vender", "objecion"],
        ["«Es caro»", "2026-12-11", "", ""],
        ["Uno nuevo", "2026-12-12", "", ""],
      ]);
      expect(edited.episodes.map((episode) => episode.id).slice(0, 2)).toEqual([third!.id, first!.id]);
      expect(edited.episodes.map((episode) => episode.id)).not.toContain(second!.id);
    });

    it("asks for the version it had: without baseUpdatedAt nothing is saved", async () => {
      const created = await createSeries(reloop);
      expect(await refusal("PATCH", `/api/series/${created.id}`, { title: "Sin versión" })).toContain(
        "Falta «baseUpdatedAt»",
      );
      expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1].title).toBe(created.title);
    });

    it("refuses with 409 when Claude saved in between, and shows the series as it is now", async () => {
      const created = await createSeries(reloop);
      const [, byClaude] = await reloop.json<Series>("PUT", `/api/series/${created.id}`, {
        json: { title: "La reescribió Claude", episodes: [{ topic: "Un solo tema" }] },
      });
      const [status, conflict] = await reloop.json<{ error: string; conflict: boolean; series: Series }>(
        "PATCH",
        `/api/series/${created.id}`,
        { json: { title: "Lo pisaría la página", baseUpdatedAt: created.updatedAt } },
      );
      expect(status).toBe(409);
      expect(conflict).toMatchObject({
        error: "La serie cambió mientras la editabas (la guardó Claude u otra pestaña)",
        conflict: true,
        series: byClaude,
      });
      expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1].title).toBe("La reescribió Claude");
    });

    it("lets only one of the saves that start from the same version win, even if they arrive together", async () => {
      const created = await createSeries(reloop);
      const statuses = await Promise.all(
        ["Uno", "Dos", "Tres"].map(
          async (title) =>
            (
              await reloop.json("PATCH", `/api/series/${created.id}`, {
                json: { title, baseUpdatedAt: created.updatedAt },
              })
            )[0],
        ),
      );
      expect([...statuses].sort()).toEqual([200, 409, 409]);
    });

    it("moves updatedAt forward on every save, even two in the same millisecond", async () => {
      const created = await createSeries(reloop);
      let base = created.updatedAt;
      for (const title of ["Uno", "Dos", "Tres", "Cuatro"]) {
        const [status, saved] = await reloop.json<Series>("PATCH", `/api/series/${created.id}`, {
          json: { title, baseUpdatedAt: base },
        });
        expect(status).toBe(200);
        expect(saved.updatedAt > base).toBe(true);
        base = saved.updatedAt;
      }
    });

    it("refuses wrong values with their reason (400) and a series that is not there (404)", async () => {
      const created = await createSeries(reloop);
      expect(
        await refusal("PATCH", `/api/series/${created.id}`, {
          baseUpdatedAt: created.updatedAt,
          episodes: [{ topic: "a", shape: "storytelling" }],
        }),
      ).toContain("El episodio 1: «shape» dice «storytelling»");
      expect(
        await refusal("PATCH", `/api/series/${created.id}`, { baseUpdatedAt: created.updatedAt, title: " " }),
      ).toContain("«title» es obligatorio");
      expect(
        await reloop.json("PATCH", "/api/series/000000000000", {
          json: { title: "x", baseUpdatedAt: "2026-01-01T00:00:00.000Z" },
        }),
      ).toEqual([404, MISSING_SERIES]);
      expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1]).toEqual(created);
    });
  });

  describe("the trash", () => {
    it("takes a series out of the list without touching its scripts, and gives it back with its episodes", async () => {
      const created = await createSeries(reloop);
      expect(await reloop.json("DELETE", `/api/series/${created.id}`)).toEqual([200, { ok: true, id: created.id }]);
      expect((await reloop.json("GET", `/api/series/${created.id}`))[0]).toBe(404);
      const [, listed] = await reloop.json<{ series: Series[] }>("GET", "/api/series");
      expect(listed.series.map((series) => series.id)).not.toContain(created.id);
      expect(await reloop.bucket.get(`series/trash/${created.id}.json`)).not.toBeNull();

      const [status, restored] = await reloop.json<Series>("POST", `/api/series/${created.id}/restore`);
      expect([status, restored]).toEqual([200, created]);
      expect(await reloop.bucket.get(`series/trash/${created.id}.json`)).toBeNull();
    });

    it("answers 404 for a series that is not there and for one that is not in the trash", async () => {
      expect(await reloop.json("DELETE", "/api/series/000000000000")).toEqual([404, MISSING_SERIES]);
      const created = await createSeries(reloop);
      const [status, answer] = await reloop.json<{ error: string }>("POST", `/api/series/${created.id}/restore`);
      expect([status, answer.error]).toEqual([404, "Esa serie no está en la papelera"]);
    });

    it("does not bring one back over a live series with the same id", async () => {
      const created = await createSeries(reloop);
      await reloop.json("DELETE", `/api/series/${created.id}`);
      await reloop.bucket.put(`series/items/${created.id}.json`, JSON.stringify({ ...created, title: "Otra" }));
      const [status] = await reloop.json("POST", `/api/series/${created.id}/restore`);
      expect(status).toBe(409);
    });

    it("empties what has been in the trash for more than 7 days when something else is deleted", async () => {
      const old = await createSeries(reloop);
      await reloop.json("DELETE", `/api/series/${old.id}`);
      const trashed = await (await reloop.bucket.get(`series/trash/${old.id}.json`))!.json<Series>();
      await reloop.bucket.put(
        `series/trash/${old.id}.json`,
        JSON.stringify({ ...trashed, deletedAt: "2026-01-01T00:00:00.000Z" }),
      );
      const other = await createSeries(reloop);
      await reloop.json("DELETE", `/api/series/${other.id}`);
      expect(await reloop.bucket.get(`series/trash/${old.id}.json`)).toBeNull();
      expect(await reloop.bucket.get(`series/trash/${other.id}.json`)).not.toBeNull();
    });
  });

  it("answers 404 with the route that does not exist, and only the owner on this computer gets in", async () => {
    expect((await reloop.json("GET", "/api/series/no-es-un-id"))[0]).toBe(404);
    const [status] = await online.json("GET", "/api/series");
    expect([401, 403, 404]).toContain(status);
  });
});

describe("the script of an episode", () => {
  const script = {
    titulo: "Es caro",
    ganchos: [{ dice: "Si te dicen que es caro, mirá esto." }],
    partes: [{ texto: "Una línea." }],
    cierre: "¿Cuál te dicen más?",
    segundos: 30,
  };

  it("remembers the episode it came from (episodio_id), shows it in the list and keeps it when saved again", async () => {
    const created = await createSeries(reloop);
    const episode = created.episodes[0]!;
    const [status, saved] = await reloop.json<{ episodio_id: string }>(
      "PUT",
      "/api/preproduction/scripts/20261208-100000",
      {
        json: { ...script, episodio_id: episode.id },
      },
    );
    expect([status, saved.episodio_id]).toEqual([200, episode.id]);
    const [, list] = await reloop.json<{ guiones: { id: string; episodio_id: string }[] }>("GET", "/api/preproduction");
    expect(list.guiones.find((row) => row.id === "20261208-100000")?.episodio_id).toBe(episode.id);
    // saved again without it (another round of Claude with --id): it still remembers it
    const [, again] = await reloop.json<{ episodio_id: string }>("PUT", "/api/preproduction/scripts/20261208-100000", {
      json: script,
    });
    expect(again.episodio_id).toBe(episode.id);
    // a script that comes from no episode says so with an empty value
    const [, plain] = await reloop.json<{ episodio_id: string }>("PUT", "/api/preproduction/scripts/20261208-110000", {
      json: script,
    });
    expect(plain.episodio_id).toBe("");
  });

  it("does not save a script that says it comes from an episode that is not there", async () => {
    const [status, answer] = await reloop.json<{ error: string }>("PUT", "/api/preproduction/scripts/20261208-120000", {
      json: { ...script, episodio_id: "000000000000" },
    });
    expect(status).toBe(404);
    expect(answer.error).toContain("Ese episodio no existe en Series");
    expect(answer.error).toContain("000000000000");
    expect((await reloop.json("GET", "/api/preproduction/scripts/20261208-120000"))[0]).toBe(404);
  });

  it("leaves the idea as it was when the script it came with names an episode that is not there", async () => {
    const [, idea] = await reloop.json<{ id: string }>("POST", "/api/ideas", { json: { title: "Una idea" } });
    const statusOfIdea = async () =>
      (await reloop.json<{ ideas: { id: string; status: string }[] }>("GET", "/api/ideas"))[1].ideas.find(
        (one) => one.id === idea.id,
      )?.status;
    expect(await statusOfIdea()).toBe("new");

    const [status] = await reloop.json("PUT", "/api/preproduction/scripts/20261208-130000", {
      json: { ...script, idea_id: idea.id, episodio_id: "000000000000" },
    });

    expect(status).toBe(404);
    expect(await statusOfIdea()).toBe("new");
  });
});

/**
 * The real bucket of the test server, with a hook that runs once right after a read of the series: what another save
 * does between the read and the put of the first one.
 */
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

describe("saving a series that another save crosses", () => {
  it("does not overwrite a save that came in between: it reads again and answers the 409", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    const env = bucketWithWriteAfterRead(key, async () => {
      // Claude saves the series after the page's save read it and before it wrote
      await reloop.json("PUT", `/api/series/${created.id}`, {
        json: { title: "La de Claude", episodes: [{ topic: "Uno" }] },
      });
    });

    const outcome = await editSeries(env as never, created.id, (existing) =>
      editedSeries(existing, { title: "La de la página", baseUpdatedAt: created.updatedAt }, new Date().toISOString()),
    ).catch((error: unknown) => error);

    expect(outcome).toMatchObject({ status: 409 });
    expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1].title).toBe("La de Claude");
  });

  it("keeps a save that started from the version it finds when it reads again", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    // a save that does not depend on the base (Claude's PUT without one) crossed by an edit of the page
    const env = bucketWithWriteAfterRead(key, async () => {
      await reloop.json("PATCH", `/api/series/${created.id}`, {
        json: { description: "De la página", baseUpdatedAt: created.updatedAt },
      });
    });
    const saved = await editSeries(env as never, created.id, (existing) =>
      replacedSeries(existing, { title: "Reescrita", episodes: [{ topic: "Uno" }] }, new Date().toISOString()),
    );
    expect(saved.title).toBe("Reescrita");
    const [, stored] = await reloop.json<Series>("GET", `/api/series/${created.id}`);
    expect(stored.updatedAt).toBe(saved.updatedAt);
    expect(stored.updatedAt > created.updatedAt).toBe(true);
  });

  it("does not bring back a series that was deleted after the save read it", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    const env = bucketWithWriteAfterRead(key, async () => {
      await reloop.json("DELETE", `/api/series/${created.id}`);
    });
    const outcome = await editSeries(env as never, created.id, (existing) =>
      editedSeries(existing, { title: "Tarde", baseUpdatedAt: created.updatedAt }, new Date().toISOString()),
    ).catch((error: unknown) => error);

    expect(outcome).toMatchObject({ status: 404 });
    expect((await reloop.json("GET", `/api/series/${created.id}`))[0]).toBe(404);
    expect(await reloop.bucket.get(key)).toBeNull();
  });
});

describe("deleting a series that an edit crosses", () => {
  it("keeps in the trash the version that was deleted, with every edit that was answered 200", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    const env = bucketWithWriteAfterRead(key, async () => {
      // the page's save enters between the delete's read and its removal
      await reloop.json("PATCH", `/api/series/${created.id}`, {
        json: { description: "Editada justo antes de borrar", baseUpdatedAt: created.updatedAt },
      });
    });

    await trashSeries(env as never, created.id, new Date().toISOString());

    expect(
      await reloop.bucket.get(key),
      "ERROR: la serie borrada quedó en su lugar. POR QUÉ: seguiría ocupando el id. CÓMO: trashSeries (web/src/server/storage/series.ts) borra la clave después de marcarla.",
    ).toBeNull();
    const [status, restored] = await reloop.json<Series>("POST", `/api/series/${created.id}/restore`);
    expect(status).toBe(200);
    expect(
      restored.description,
      "ERROR: la papelera guardó la versión vieja de la serie aunque una edición ya había respondido 200. POR QUÉ: «Deshacer» pierde un cambio confirmado. CÓMO: trashSeries (web/src/server/storage/series.ts) tiene que borrar la versión que queda en la papelera: marcar la serie como borrada con un put condicional (etagMatches) y repetir si cruzó.",
    ).toBe("Editada justo antes de borrar");
  });

  it("lets only the delete that wins write the trash: a slower one never puts an older version over it", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    // delete A reads V1; then an edit saves V2 and delete B (the second click) copies and removes V2; only then A goes on
    const env = bucketWithWriteAfterRead(key, async () => {
      await reloop.json("PATCH", `/api/series/${created.id}`, {
        json: { description: "V2 editada", baseUpdatedAt: created.updatedAt },
      });
      expect((await reloop.json("DELETE", `/api/series/${created.id}`))[0]).toBe(200);
    });

    const outcome = await trashSeries(env as never, created.id, new Date().toISOString()).catch(
      (error: unknown) => error,
    );

    expect(
      outcome,
      "ERROR: el borrado que perdió no respondió 404. POR QUÉ: la serie ya la borró otro pedido. CÓMO: trashSeries (web/src/server/storage/series.ts) relee y, si la serie está marcada o no está, da 404.",
    ).toMatchObject({ status: 404 });
    const [status, restored] = await reloop.json<Series>("POST", `/api/series/${created.id}/restore`);
    expect(status).toBe(200);
    expect(
      restored.description,
      "ERROR: «Deshacer» restauró una versión vieja porque un borrado que perdió escribió la papelera. POR QUÉ: se pierde una edición confirmada. CÓMO: en trashSeries (web/src/server/storage/series.ts) la marca condicional sobre la serie viva va primero; solo el borrado que la logra copia a la papelera.",
    ).toBe("V2 editada");
  });

  it("restores a series that was marked as deleted when the process stopped before the copy to the trash", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    await reloop.bucket.put(key, JSON.stringify({ ...created, deletedAt: new Date().toISOString() }));
    expect((await reloop.json("GET", `/api/series/${created.id}`))[0]).toBe(404);

    const [status, restored] = await reloop.json<Series>("POST", `/api/series/${created.id}/restore`);
    expect(
      [status, restored.id],
      "ERROR: no se pudo restaurar una serie marcada como borrada que no llegó a la papelera. POR QUÉ: un corte entre la marca y la copia la perdería. CÓMO: restoreSeries (web/src/server/storage/series.ts) toma la versión de la marca si la papelera no la tiene.",
    ).toEqual([200, created.id]);
    expect("deletedAt" in restored).toBe(false);
    expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1].title).toBe(created.title);
  });

  it("answers 404 to an edit that arrives after the delete decided, and keeps that edit out of the trash", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    const env = bucketWithWriteAfterRead(key, async () => {
      await reloop.json("PATCH", `/api/series/${created.id}`, {
        json: { title: "Una", baseUpdatedAt: created.updatedAt },
      });
    });
    await trashSeries(env as never, created.id, new Date().toISOString());
    const [status] = await reloop.json("PATCH", `/api/series/${created.id}`, {
      json: { title: "Tarde", baseUpdatedAt: created.updatedAt },
    });
    expect(
      status,
      "ERROR: una edición después del borrado no dio 404. POR QUÉ: podría recrear la serie borrada. CÓMO: editSeries y readSeries (web/src/server/storage/series.ts) tratan la marca de borrada como «no existe».",
    ).toBe(404);
  });

  it("treats a series marked as deleted as not there, even if the process stopped before removing it, and restores it", async () => {
    const created = await createSeries(reloop);
    const key = `series/items/${created.id}.json`;
    // what is left when the delete stopped after marking the series and copying it to the trash, before removing it
    const marked = { ...created, deletedAt: new Date().toISOString() };
    await reloop.bucket.put(key, JSON.stringify(marked));
    await reloop.bucket.put(`series/trash/${created.id}.json`, JSON.stringify(marked));

    expect(
      (await reloop.json("GET", `/api/series/${created.id}`))[0],
      "ERROR: una serie marcada como borrada se sigue viendo. POR QUÉ: un corte antes del borrado final la dejaría viva a medias. CÓMO: readDocument/listDocuments de web/src/server/storage/series.ts ignoran las vivas con deletedAt.",
    ).toBe(404);
    const [, listed] = await reloop.json<{ series: Series[] }>("GET", "/api/series");
    expect(
      listed.series.map((one) => one.id),
      "ERROR: una serie marcada como borrada se sigue viendo. POR QUÉ: un corte antes del borrado final la dejaría viva a medias. CÓMO: readDocument/listDocuments de web/src/server/storage/series.ts ignoran las vivas con deletedAt.",
    ).not.toContain(created.id);
    expect(
      (
        await reloop.json("PATCH", `/api/series/${created.id}`, {
          json: { title: "x", baseUpdatedAt: created.updatedAt },
        })
      )[0],
      "ERROR: una serie marcada como borrada se sigue viendo. POR QUÉ: un corte antes del borrado final la dejaría viva a medias. CÓMO: readDocument/listDocuments de web/src/server/storage/series.ts ignoran las vivas con deletedAt.",
    ).toBe(404);

    const [status, restored] = await reloop.json<Series>("POST", `/api/series/${created.id}/restore`);
    expect([status, restored.id, "deletedAt" in restored]).toEqual([200, created.id, false]);
    expect((await reloop.json<Series>("GET", `/api/series/${created.id}`))[1].title).toBe(created.title);
  });
});
