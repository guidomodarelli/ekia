// @vitest-environment node
/**
 * What a series may hold is checked twice: by the server (`server/storage/series.ts`, which refuses a wrong body with
 * its reason) and by `tools/series.py` (which stops it before saving). If they disagree, Claude is told a series is
 * fine that the server then refuses, or the other way round. Here both read the same bodies: the same limits, the same
 * lists, and for every wrong body the same message.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "../web/src/server/http.ts";
import { SCRIPT_INTENTS, SCRIPT_SHAPES } from "../web/src/server/storage/script-intent.ts";
import {
  MAX_EPISODES,
  MAX_EPISODE_TOPIC_LENGTH,
  MAX_SERIES_DESCRIPTION_LENGTH,
  MAX_SERIES_GOAL_LENGTH,
  MAX_SERIES_TITLE_LENGTH,
} from "../web/src/server/storage/series-limits.ts";
import { newSeries } from "../web/src/server/storage/series.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

const episode = (fields: Record<string, unknown> = {}) => ({ topic: "Un tema", ...fields });
const withEpisodes = (episodes: unknown) => ({ title: "Una serie", episodes });
const duplicate = { id: "aaaaaaaaaaaa", topic: "Uno" };

/** Bodies that must be refused, each one with its first problem. */
const WRONG_BODIES: Record<string, unknown> = {
  "no es un objeto": ["una serie"],
  "sin título": { episodes: [episode()] },
  "título que no es texto": { title: 5, episodes: [episode()] },
  "descripción que no es texto": { title: "Una serie", description: ["x"], episodes: [episode()] },
  "sin lista de episodios": { title: "Una serie" },
  "lista vacía": withEpisodes([]),
  "demasiados episodios": withEpisodes(Array.from({ length: MAX_EPISODES + 1 }, () => episode())),
  "episodio que no es un objeto": withEpisodes([episode(), "dos"]),
  "episodio sin tema": withEpisodes([episode(), episode({ topic: "  " })]),
  "tema que no es texto": withEpisodes([episode({ topic: 5 })]),
  "fecha que no existe": withEpisodes([episode({ date: "2026-02-30" })]),
  "fecha con otro formato": withEpisodes([episode({ date: "10/12/2026" })]),
  "fecha que no es texto": withEpisodes([episode({ date: 20261210 })]),
  "intención fuera de lista": withEpisodes([episode({ intent: "alcance" })]),
  "formato fuera de lista": withEpisodes([episode(), episode({ shape: "storytelling" })]),
  "formato que no es texto": withEpisodes([episode({ shape: ["pasos"] })]),
  "fecha de inicio inválida": { ...withEpisodes([episode()]), startDate: "2026-13-01" },
  "id con otra forma": withEpisodes([episode({ id: "no-es-un-id" })]),
  "título larguísimo": { ...withEpisodes([episode()]), title: "x".repeat(MAX_SERIES_TITLE_LENGTH + 20) },
  "descripción larguísima": {
    ...withEpisodes([episode()]),
    description: "d".repeat(MAX_SERIES_DESCRIPTION_LENGTH + 1),
  },
  "tema larguísimo, con emojis": withEpisodes([
    episode(),
    episode({ topic: "😀".repeat(MAX_EPISODE_TOPIC_LENGTH / 2 + 1) }),
  ]),
  "meta que no es texto": { ...withEpisodes([episode()]), goal: 10 },
  "meta larguísima": { ...withEpisodes([episode()]), goal: "m".repeat(MAX_SERIES_GOAL_LENGTH + 1) },
  "plazo que no existe": { ...withEpisodes([episode()]), goal: "10 clientes", deadline: "2027-02-30" },
  "id repetido": withEpisodes([duplicate, { ...duplicate, topic: "Dos" }]),
};

/** Bodies both must accept. */
const GOOD_BODIES: Record<string, unknown> = {
  mínima: withEpisodes([episode()]),
  completa: {
    title: "Una serie",
    description: "De qué va",
    goal: "Conseguir 10 clientes",
    deadline: "2027-01-31",
    startDate: "2026-12-10",
    episodes: [episode({ id: "aaaaaaaaaaaa", date: "2026-12-10", intent: "vender", shape: "objecion" }), episode()],
  },
  "con vacíos que significan «sin elegir»": withEpisodes([episode({ date: "", intent: null, shape: "", id: "" })]),
  "justo en los límites": {
    title: ` ${"x".repeat(MAX_SERIES_TITLE_LENGTH)}\u00a0 `,
    description: `${"d".repeat(MAX_SERIES_DESCRIPTION_LENGTH)}\n\n`,
    episodes: Array.from({ length: MAX_EPISODES }, () => episode({ topic: "😀".repeat(MAX_EPISODE_TOPIC_LENGTH / 2) })),
  },
};

/** What `tools/series.py` says of each body (its `check_series`) and its lists and limits. */
function pythonSays(bodies: Record<string, unknown>): {
  errors: Record<string, string[]>;
  intents: [string, string][];
  shapes: [string, string][];
  limits: Record<string, number>;
} {
  const program =
    "import json, sys; sys.path.insert(0, 'tools'); import series as s; " +
    "bodies = json.load(sys.stdin); " +
    "print(json.dumps({'errors': {name: s.check_series(body) for name, body in bodies.items()}, " +
    "'intents': list(s.INTENTS.items()), 'shapes': list(s.SHAPES.items()), " +
    "'limits': {'episodes': s.MAX_EPISODES, 'title': s.MAX_TITLE_LENGTH, " +
    "'description': s.MAX_DESCRIPTION_LENGTH, 'goal': s.MAX_GOAL_LENGTH, 'topic': s.MAX_TOPIC_LENGTH}}))";
  return JSON.parse(
    execFileSync(KIT_PYTHON, ["-I", "-c", program], { cwd: KIT_DIR, encoding: "utf8", input: JSON.stringify(bodies) }),
  );
}

/** The message of the first problem the server finds, or null when it takes the body. */
function serverSays(body: unknown): string | null {
  try {
    // replacing a series is the path that checks and keeps the ids a body brings
    newSeries(body, "bbbbbbbbbbbb", "2026-12-08T10:00:00.000Z", true);
    return null;
  } catch (caught) {
    if (caught instanceof ApiFailure) return String(caught.body.error);
    throw caught;
  }
}

describe("what tools/series.py and the server accept of a series", () => {
  const python = pythonSays({ ...WRONG_BODIES, ...GOOD_BODIES });

  it("share the lists of intentions and formats, and the limits", () => {
    expect(python.intents).toEqual(Object.entries(SCRIPT_INTENTS));
    expect(python.shapes).toEqual(Object.entries(SCRIPT_SHAPES));
    expect(python.limits).toEqual({
      episodes: MAX_EPISODES,
      title: MAX_SERIES_TITLE_LENGTH,
      description: MAX_SERIES_DESCRIPTION_LENGTH,
      goal: MAX_SERIES_GOAL_LENGTH,
      topic: MAX_EPISODE_TOPIC_LENGTH,
    });
  });

  it.each(Object.keys(GOOD_BODIES))("both take a body that is %s", (name) => {
    expect([name, python.errors[name], serverSays(GOOD_BODIES[name])]).toEqual([name, [], null]);
  });

  it.each(Object.keys(WRONG_BODIES))("both refuse a body with %s, with the same words", (name) => {
    const server = serverSays(WRONG_BODIES[name]);
    expect(
      server,
      `ERROR: el servidor aceptó «${name}». POR QUÉ: series.py lo frena y Claude no podría guardarlo. CÓMO: igualá web/src/server/storage/series.ts con tools/series.py.`,
    ).not.toBeNull();
    expect(
      python.errors[name]?.[0],
      `ERROR: series.py no dice lo mismo que el servidor con «${name}». POR QUÉ: Claude ve un mensaje distinto según por dónde guarde. CÓMO: igualá check_series (tools/series.py) con storage/series.ts.`,
    ).toBe(server);
  });
});
