/**
 * What the Series page works out before it shows or sends anything: reordering episodes (the days stay in their places),
 * the day a new episode gets, the request copied for Claude's chat, the idea an episode brings to Guiones' composer and
 * the request that script goes out with.
 */
import { describe, expect, it } from "vitest";
import type { Episode, Series } from "../../web/src/app/api/queries/series.ts";
import { scriptRequest } from "../../web/src/app/routes/preproduction/script-text.ts";
import {
  EPISODE_COUNTS,
  episodeAsScriptIdea,
  episodeScripts,
  mergeSeries,
  moveEpisode,
  nextEpisodeDate,
  seriesRequest,
  weekdayOf,
} from "../../web/src/app/routes/series/series-model.ts";

const episode = (id: string, topic: string, date = "", extra: Partial<Episode> = {}): Episode => ({
  id,
  topic,
  date,
  intent: "",
  shape: "",
  ...extra,
});

const THREE = [
  episode("a", "Es caro", "2026-12-10", { intent: "vender" }),
  episode("b", "No tengo tiempo", "2026-12-11"),
  episode("c", "Ya probé", "2026-12-12", { shape: "objecion" }),
];

describe("moveEpisode", () => {
  it("moves the topic and leaves each day in its place", () => {
    const moved = moveEpisode(THREE, 2, 0);
    expect(moved.map((one) => one.id)).toEqual(["c", "a", "b"]);
    expect(moved.map((one) => one.date)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
    // what is not the day travels with its episode
    expect(moved[0]).toMatchObject({ topic: "Ya probé", shape: "objecion" });
    expect(moved[1]).toMatchObject({ topic: "Es caro", intent: "vender" });
  });

  it("works down, keeps the days of episodes that have none and does not change the list it was given", () => {
    const mixed = [episode("a", "Uno", "2026-12-10"), episode("b", "Dos"), episode("c", "Tres", "2026-12-12")];
    const moved = moveEpisode(mixed, 0, 1);
    expect(moved.map((one) => [one.id, one.date])).toEqual([
      ["b", "2026-12-10"],
      ["a", ""],
      ["c", "2026-12-12"],
    ]);
    expect(mixed.map((one) => one.id)).toEqual(["a", "b", "c"]);
  });

  it("returns the same list when the place does not exist or does not change", () => {
    expect(moveEpisode(THREE, 0, 0)).toEqual(THREE);
    expect(moveEpisode(THREE, 2, 3)).toEqual(THREE);
    expect(moveEpisode(THREE, 0, -1)).toEqual(THREE);
  });
});

describe("nextEpisodeDate", () => {
  it("is the day after the last day the series has, changing month and year", () => {
    expect(nextEpisodeDate(THREE)).toBe("2026-12-13");
    expect(nextEpisodeDate([episode("a", "Uno", "2026-12-31")])).toBe("2027-01-01");
    expect(nextEpisodeDate([episode("a", "Uno", "2028-02-28")])).toBe("2028-02-29");
  });

  it("is the day after the latest day, not after the day of the last episode of the list", () => {
    expect(
      nextEpisodeDate([
        episode("a", "Uno", "2026-12-10"),
        episode("b", "Dos", "2026-12-20"),
        episode("c", "Tres", "2026-12-12"),
      ]),
    ).toBe("2026-12-21");
    expect(nextEpisodeDate([episode("a", "Uno", "2026-12-20"), episode("b", "Dos")])).toBe("2026-12-21");
  });

  it("looks for the last episode that has a day and is empty when none has", () => {
    expect(nextEpisodeDate([episode("a", "Uno", "2026-12-10"), episode("b", "Dos")])).toBe("2026-12-11");
    expect(nextEpisodeDate([episode("a", "Uno")])).toBe("");
    expect(nextEpisodeDate([])).toBe("");
  });
});

describe("weekdayOf", () => {
  it("names the weekday of a day, and nothing for a day that is not one", () => {
    expect(weekdayOf("2026-12-10")).toMatch(/^jue/);
    expect(weekdayOf("")).toBe("");
    expect(weekdayOf("2026-02-30")).toBe("");
  });
});

describe("episodeScripts", () => {
  it("are the scripts that say they come from the episode, in the order of the list", () => {
    const scripts = [
      { id: "20261208-100000", episodio_id: "b" },
      { id: "20261208-110000", episodio_id: "a" },
      { id: "20261208-120000", episodio_id: "b" },
      { id: "20261208-130000" },
    ];
    expect(episodeScripts("b", scripts).map((script) => script.id)).toEqual(["20261208-100000", "20261208-120000"]);
    expect(episodeScripts("zzz", scripts)).toEqual([]);
  });
});

describe("seriesRequest", () => {
  it("asks for the series with the topic, the count and where to save it, with the values that go in the file", () => {
    const request = seriesRequest({ topic: "Objeciones de mis clientes", count: 7, startDate: "" });
    expect(request).toContain("Armame una serie de 7 episodios sobre: Objeciones de mis clientes");
    expect(request).toContain("series.py save");
    expect(request).toContain('"topic"');
    expect(request).toContain('"intent"');
    expect(request).toContain("educar | inspirar | entretener | vender");
    expect(request).toContain("objecion");
    expect(request).toContain("se entiende solo");
    expect(request).not.toContain("startDate");
  });

  it("says one episode per day from the start date when it has one, and asks Claude to propose the decisions", () => {
    const request = seriesRequest({ topic: "Errores comunes", count: 5, startDate: "2026-12-10" });
    expect(request).toContain('"startDate": "2026-12-10"');
    expect(request).toMatch(/un episodio por d[ií]a/i);
    expect(request).toMatch(/intenci[oó]n y un formato/);
    expect(request).toMatch(/no inventes/i);
  });

  it("keeps the topic as the person wrote it, even long and with several lines", () => {
    const topic = `Una serie sobre ${"mis clientes y sus dudas ".repeat(30)}\nsegunda línea`;
    expect(seriesRequest({ topic, count: 3, startDate: "" })).toContain(topic.trim());
  });

  it("limits the count of episodes to what the server takes", () => {
    expect(EPISODE_COUNTS.min).toBe(1);
    expect(EPISODE_COUNTS.max).toBe(100);
    expect(EPISODE_COUNTS.default).toBeGreaterThanOrEqual(3);
  });
});

describe("episodeAsScriptIdea", () => {
  const series: Series = {
    id: "s1",
    title: "Objeciones de los clientes",
    description: "Una por día",
    episodes: THREE,
    createdAt: "2026-12-08T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
  };

  it("is the topic, the place in the series and that it has to be understood alone", () => {
    const idea = episodeAsScriptIdea(series, THREE[1]!);
    expect(idea.startsWith("No tengo tiempo\n\n")).toBe(true);
    expect(idea).toContain("episodio 2 de 3");
    expect(idea).toContain("«Objeciones de los clientes»");
    expect(idea).toContain("se entiende solo");
  });

  it("is only the topic when the episode is not in that series", () => {
    expect(episodeAsScriptIdea(series, episode("zzz", "Otro tema"))).toBe("Otro tema");
  });
});

describe("the request of a script that comes from an episode", () => {
  it("carries the episode id and the series name so the script remembers it", () => {
    const request = scriptRequest(30, "Es caro", {
      kind: "episode",
      id: "abc123abc123",
      title: "Es caro",
      seriesTitle: "Objeciones",
    });
    expect(request).toContain("Sale del episodio abc123abc123 de la serie «Objeciones» de la página Series");
    expect(request).toContain('"episodio_id": "abc123abc123"');
    expect(request).not.toContain("idea_id");
  });

  it("keeps the idea's own line for an idea", () => {
    const request = scriptRequest(30, "Mi idea", { kind: "idea", id: "abc", title: "Mi idea" });
    expect(request).toContain('"idea_id": "abc"');
    expect(request).not.toContain("episodio_id");
  });
});

const at = (id: string, title: string, updatedAt: string): Series => ({
  id,
  title,
  description: "",
  episodes: THREE,
  createdAt: "2026-12-08T10:00:00.000Z",
  updatedAt,
});

describe("mergeSeries", () => {
  it("puts an answer in place of the series that has its id", () => {
    const list = [at("s1", "Vieja", "2026-12-08T10:00:00.000Z"), at("s2", "Otra", "2026-12-08T10:00:00.000Z")];
    const merged = mergeSeries(list, at("s1", "Nueva", "2026-12-08T10:00:01.000Z"));
    expect(merged.map((one) => one.title)).toEqual(["Nueva", "Otra"]);
    expect(list[0]!.title).toBe("Vieja");
  });

  it("never puts a late answer over a newer version", () => {
    const list = [at("s1", "La de ahora", "2026-12-08T10:00:05.000Z")];
    expect(mergeSeries(list, at("s1", "Una respuesta vieja", "2026-12-08T10:00:01.000Z"))[0]!.title).toBe(
      "La de ahora",
    );
  });

  it("leaves the list as it was when the series is not in it", () => {
    const list = [at("s1", "Una", "2026-12-08T10:00:00.000Z")];
    expect(mergeSeries(list, at("s9", "Ajena", "2026-12-08T10:00:00.000Z"))).toEqual(list);
  });
});

describe("the goal of a series in the script's idea", () => {
  it("tells Claude the goal, its deadline and which day the episode is", () => {
    const series = { ...at("s1", "Mi reto", "2026-12-08T10:00:00.000Z"), goal: "Conseguir 10 clientes" };
    const second = THREE[1]!;
    expect(episodeAsScriptIdea({ ...series, deadline: "2027-01-31" }, second)).toContain(
      "Es el episodio 2 de 3 de la serie «Mi reto», y se entiende solo, aunque sea parte de la serie. La meta de la serie es: Conseguir 10 clientes (hasta el 2027-01-31).",
    );
    expect(episodeAsScriptIdea({ ...series, goal: "" }, second)).not.toContain("meta");
  });
});
