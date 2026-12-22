/**
 * What the Historias page works out before it shows or sends anything: which stories each filter shows, how the screens
 * reorder, a screen's text for copying and the request copied for Claude's chat.
 */
import { describe, expect, it } from "vitest";
import type { Frame, Sticker, Story } from "../../web/src/app/api/queries/stories.ts";
import {
  STORY_FILTERS,
  countsByFilter,
  frameClipboardText,
  WEEK_GUIDE,
  isFrameEmpty,
  kindAfterGroupChange,
  kindsOfGroup,
  mergeStories,
  moveFrame,
  newFrame,
  refusalOfStoryFile,
  stickerSummary,
  stickerWithType,
  stickerGap,
  storiesInGroups,
  storiesRequest,
  storiesWithFilter,
  type StoryFilter,
} from "../../web/src/app/routes/stories/stories-model.ts";
import {
  STORY_KINDS,
  MAX_STICKER_OPTION_LENGTH,
  MAX_STORY_FRAMES,
  MAX_STORY_TITLE_LENGTH,
  STICKER_TYPES,
  STORY_PURPOSES,
} from "../../web/src/server/storage/stories-limits.ts";

const frame = (id: string, visual = "", extra: Partial<Frame> = {}): Frame => ({
  id,
  visual,
  text: "",
  sticker: { type: "none", prompt: "", options: [] },
  media: null,
  ...extra,
});

const story = (id: string, status: Story["status"], extra: Partial<Story> = {}): Story => ({
  id,
  title: `Historia ${id}`,
  purpose: "",
  kind: "",
  status,
  why: "",
  scriptId: "",
  frames: [frame("f1", "Algo")],
  feedback: { replies: null, note: "" },
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  publishedAt: "",
  ...extra,
});

const ALL = [
  story("a", "idea"),
  story("b", "ready"),
  story("c", "published"),
  story("d", "discarded"),
  story("e", "idea"),
];

const ids = (filter: StoryFilter) => storiesWithFilter(ALL, filter).map((one) => one.id);
const file = (name: string, bytes: number) => ({ name, size: bytes }) as File;

describe("the filters", () => {
  it("show what is left to publish (ideas and ready ones), the published, the discarded, and all", () => {
    expect(ids("pending")).toEqual(["a", "b", "e"]);
    expect(ids("published")).toEqual(["c"]);
    expect(ids("discarded")).toEqual(["d"]);
    expect(ids("all")).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("are called as the person says them, in this order", () => {
    expect(STORY_FILTERS.map((filter) => filter.label)).toEqual(["Por publicar", "Publicadas", "Descartadas", "Todas"]);
  });

  it("count how many stories each one shows", () => {
    expect(countsByFilter(ALL)).toEqual({ pending: 3, published: 1, discarded: 1, all: 5 });
    expect(countsByFilter([])).toEqual({ pending: 0, published: 0, discarded: 0, all: 0 });
  });
});

describe("moveFrame", () => {
  const frames = [frame("a", "uno"), frame("b", "dos"), frame("c", "tres")];

  it("moves a screen to another place with all it has", () => {
    expect(moveFrame(frames, 2, 0).map((one) => one.id)).toEqual(["c", "a", "b"]);
    expect(moveFrame(frames, 0, 1).map((one) => one.id)).toEqual(["b", "a", "c"]);
  });

  it("changes nothing when a place does not exist or does not change", () => {
    for (const [from, to] of [
      [0, 0],
      [0, 3],
      [-1, 0],
      [1.5, 0],
    ] as const)
      expect(moveFrame(frames, from, to).map((one) => one.id)).toEqual(["a", "b", "c"]);
  });
});

describe("newFrame", () => {
  it("is a screen with what is seen, no text, no sticker and no file", () => {
    expect(newFrame("abcdefabcdef", "  La pantalla del editor ")).toEqual({
      id: "abcdefabcdef",
      visual: "La pantalla del editor",
      text: "",
      sticker: { type: "none", prompt: "", options: [] },
      media: null,
    });
  });
});

describe("frameClipboardText", () => {
  it("is the text of the screen as it is written, lines included", () => {
    expect(frameClipboardText(frame("a", "Algo", { text: "Línea uno\nLínea dos" }))).toBe("Línea uno\nLínea dos");
  });
});

describe("mergeStories", () => {
  it("puts a saved story in place of the one with its id, unless the list has a newer one", () => {
    const older = story("a", "idea", { updatedAt: "2026-12-01T10:00:00.000Z" });
    const newer = story("a", "ready", { updatedAt: "2026-12-02T10:00:00.000Z" });
    expect(mergeStories([older, story("b", "idea")], newer).map((one) => one.status)).toEqual(["ready", "idea"]);
    expect(mergeStories([newer], older)[0]).toBe(newer);
    expect(mergeStories([story("b", "idea")], newer)).toHaveLength(1);
  });
});

describe("storiesRequest", () => {
  const request = storiesRequest({ topic: "  el detrás de escena de mis clientes ", purpose: "brand" });

  it("asks for what the person wrote and for what the story is for", () => {
    expect(request).toContain("el detrás de escena de mis clientes");
    expect(request).toContain("Para qué son: De marca (brand)");
  });

  it("asks to read first what was learned, the stories, the ideas and the scripts that are there", () => {
    for (const command of ["stories.py learnings", "stories.py list", "ideas.py list", "preproduction.py list"])
      expect(
        request,
        `ERROR: el pedido no manda a leer «${command}». POR QUÉ: Claude propondría sin saber qué anduvo ni qué hay ya. CÓMO: sumalo en storiesRequest (web/src/app/routes/stories/stories-model.ts).`,
      ).toContain(command);
  });

  it("asks for three different sequences, to wait for the person's okay and to save them with stories.py save", () => {
    expect(request).toMatch(/3 secuencias distintas/);
    expect(request).toMatch(/visto bueno/);
    expect(request).toContain("stories.py save");
  });

  it("forbids inventing experiences, results and testimonials", () => {
    expect(request).toMatch(/No inventes experiencias, resultados ni testimonios/);
  });

  it("carries the format of the JSON with the limits and the values of every list", () => {
    expect(request).toContain('"frames"');
    for (const kind of Object.keys(STICKER_TYPES).filter((key) => key !== "none")) expect(request).toContain(kind);
    for (const purpose of Object.keys(STORY_PURPOSES)) expect(request).toContain(purpose);
    expect(request).toContain(String(MAX_STORY_FRAMES));
    expect(request).toContain(String(MAX_STORY_TITLE_LENGTH));
    expect(request).toContain(String(MAX_STICKER_OPTION_LENGTH));
  });

  it("says how many screens work best: 3 to 5, and 5 to 7 for the questions and answers", () => {
    expect(
      request,
      "ERROR: el pedido no dice cuántas pantallas convienen según el tipo. POR QUÉ: Claude armaría las preguntas y respuestas con las de una historia común. CÓMO: framesTip en web/src/app/routes/stories/stories-model.ts, con RECOMMENDED_FRAMES y RECOMMENDED_FRAMES_BY_KIND.",
    ).toContain("lo que mejor anda son 3 a 5 pantallas, y 5 a 7 si es strategic_qa (Preguntas y respuestas); hasta 10");
  });

  it("has no purpose line when the person did not choose one, and no topic when there is none", () => {
    const open = storiesRequest({ topic: "", purpose: "" });
    expect(open).not.toContain("Para qué son");
    expect(open).toMatch(/lo que veas que falta/);
    expect(open).toContain("stories.py save");
  });
});

describe("storiesRequest for a script", () => {
  const request = storiesRequest({
    topic: "",
    purpose: "",
    script: { id: "20261208-120000", title: "Cómo edito un reel en 10 minutos" },
  });

  it("says which script the stories go with, how to read it and to put its id in every story", () => {
    expect(
      request,
      "ERROR: el pedido no nombra el guion. POR QUÉ: Claude no sabría con qué guion acompañar las historias. CÓMO: sumá `script` a storiesRequest (stories-model.ts).",
    ).toContain("Cómo edito un reel en 10 minutos");
    expect(request).toContain("preproduction.py show 20261208-120000");
    expect(request).toContain('"scriptId": "20261208-120000"');
  });

  it("keeps everything the plain request asks (what to read first, the format, the limits)", () => {
    for (const piece of ["stories.py learnings", "stories.py save", "No inventes experiencias", '"frames"'])
      expect(request).toContain(piece);
  });

  it("without a script it does not mention one", () => {
    expect(storiesRequest({ topic: "", purpose: "" })).not.toContain("preproduction.py show");
  });
});

describe("stickerSummary", () => {
  it("says nothing for a screen without sticker", () => {
    expect(stickerSummary({ type: "none", prompt: "", options: [] })).toBe("");
  });

  it("says the kind and what it carries: the question, the word, the button's text and the poll's answers", () => {
    expect(stickerSummary({ type: "poll", prompt: "¿Cuál?", options: ["Este", "Aquel"] })).toBe(
      "Encuesta: ¿Cuál? (Este / Aquel)",
    );
    expect(stickerSummary({ type: "question", prompt: "¿Qué querés ver?", options: [] })).toBe(
      "Caja de preguntas: ¿Qué querés ver?",
    );
    expect(stickerSummary({ type: "reply", prompt: "GUIA", options: [] })).toBe("Que respondan la historia: GUIA");
    expect(stickerSummary({ type: "link", prompt: "Reservá", options: [] })).toBe("Enlace: Reservá");
  });
});

describe("isFrameEmpty", () => {
  it("is true only when there is nothing seen, no text, no sticker and no file", () => {
    expect(isFrameEmpty(frame("a"))).toBe(true);
    expect(isFrameEmpty(frame("a", "  ", { text: " \n " }))).toBe(true);
    expect(isFrameEmpty(frame("a", "Algo"))).toBe(false);
    expect(isFrameEmpty(frame("a", "", { text: "Hola" }))).toBe(false);
    expect(isFrameEmpty(frame("a", "", { sticker: { type: "link", prompt: "Mirá", options: [] } }))).toBe(false);
    expect(
      isFrameEmpty(frame("a", "", { media: { id: "b".repeat(32), name: "a.png", type: "image/png", bytes: 5 } })),
    ).toBe(false);
  });
});

describe("the sticker of a screen", () => {
  it("changes its kind keeping what was written when the new one uses it, and starts a poll with two empty options", () => {
    const question: Sticker = { type: "question", prompt: "¿Y vos?", options: [] };
    expect(stickerWithType(question, "reply")).toEqual({ type: "reply", prompt: "¿Y vos?", options: [] });
    expect(stickerWithType(question, "poll")).toEqual({ type: "poll", prompt: "¿Y vos?", options: ["", ""] });
    expect(stickerWithType({ type: "poll", prompt: "¿?", options: ["a", "b"] }, "link")).toEqual({
      type: "link",
      prompt: "¿?",
      options: [],
    });
    expect(stickerWithType(question, "none")).toEqual({ type: "none", prompt: "", options: [] });
  });

  it("says what is missing before Reloop would refuse it, and nothing when it is complete", () => {
    expect(stickerGap({ type: "none", prompt: "", options: [] })).toBeNull();
    expect(stickerGap({ type: "question", prompt: "  ", options: [] })).toBe("Falta la pregunta");
    expect(stickerGap({ type: "reply", prompt: "", options: [] })).toBe("Falta la palabra o la pregunta");
    expect(stickerGap({ type: "link", prompt: "", options: [] })).toBe("Falta el texto del botón");
    expect(stickerGap({ type: "poll", prompt: "", options: ["a", "b"] })).toBe("Falta la pregunta");
    expect(stickerGap({ type: "poll", prompt: "¿?", options: ["a", " "] })).toBe(
      "Una encuesta lleva de 2 a 4 opciones",
    );
    expect(stickerGap({ type: "poll", prompt: "¿?", options: ["a", "b"] })).toBeNull();
    expect(stickerGap({ type: "link", prompt: "Mirá", options: [] })).toBeNull();
  });
});

describe("refusalOfStoryFile", () => {
  const MEGABYTE = 1024 * 1024;

  it("takes photos up to 20 MB and videos up to 100 MB", () => {
    expect(refusalOfStoryFile(file("a.png", 20 * MEGABYTE))).toBeNull();
    expect(refusalOfStoryFile(file("A.JPG", 1000))).toBeNull();
    expect(refusalOfStoryFile(file("a.webp", 1000))).toBeNull();
    expect(refusalOfStoryFile(file("a.MP4", 100 * MEGABYTE))).toBeNull();
    expect(refusalOfStoryFile(file("a.mov", 1000))).toBeNull();
  });

  it("says why a file does not go: the kind, or the size with both limits", () => {
    expect(refusalOfStoryFile(file("a.gif", 10))).toBe(
      "«a.gif» no se puede subir: tiene que ser una foto (PNG, JPG o WEBP) o un video (MP4 o MOV)",
    );
    expect(refusalOfStoryFile(file("sin-extension", 10))).toContain("no se puede subir");
    expect(refusalOfStoryFile(file("a.png", 25 * MEGABYTE))).toBe(
      "«a.png» pesa 25 MB y se admiten hasta 20 MB las fotos y 100 MB los videos",
    );
    expect(refusalOfStoryFile(file("a.mp4", 101 * MEGABYTE))).toContain("pesa 101 MB");
  });
});

const withGroup = (id: string, purpose: string, status: Story["status"] = "idea") => story(id, status, { purpose });

describe("storiesInGroups", () => {
  it("lists the groups in their order (De marca, Vender sin vender, De venta), each with its line, and the stories without a group last", () => {
    const groups = storiesInGroups(
      [withGroup("a", "sell"), withGroup("b", "brand"), withGroup("c", ""), withGroup("d", "brand")],
      "all",
    );
    expect(groups.map((group) => [group.label, group.stories.map((one) => one.id)])).toEqual([
      ["De marca", ["b", "d"]],
      ["Vender sin vender", []],
      ["De venta", ["a"]],
      ["Sin elegir", ["c"]],
    ]);
    expect(groups.every((group) => group.hint.length > 0)).toBe(true);
  });

  it("leaves «Sin elegir» out when nothing is in it, and keeps the empty groups", () => {
    const groups = storiesInGroups([withGroup("a", "show")], "all");
    expect(groups.map((group) => group.label)).toEqual(["De marca", "Vender sin vender", "De venta"]);
    expect(groups[1]!.stories).toHaveLength(1);
    expect(groups[0]!.stories).toEqual([]);
  });

  it("combines with the status filter", () => {
    const stories = [
      withGroup("a", "brand", "published"),
      withGroup("b", "brand", "idea"),
      withGroup("c", "sell", "ready"),
    ];
    expect(storiesInGroups(stories, "pending").map((group) => group.stories.map((one) => one.id))).toEqual([
      ["b"],
      [],
      ["c"],
    ]);
    expect(storiesInGroups(stories, "published").map((group) => group.stories.length)).toEqual([1, 0, 0]);
  });

  it("names each group by its purpose key, so «Pedir ideas» knows which one it is", () => {
    expect(storiesInGroups([], "all").map((group) => group.purpose)).toEqual(["brand", "show", "sell"]);
  });
});

describe("the kinds", () => {
  it("lists the kinds of a group with what each is, and says which only go when it really happened", () => {
    expect(kindsOfGroup("brand").map((kind) => kind.value)).toEqual([
      "behind_scenes",
      "daily_life",
      "personal_story",
      "opinion",
    ]);
    expect(kindsOfGroup("brand").find((kind) => kind.value === "personal_story")).toMatchObject({
      label: "Historia personal",
      hint: "un error, un cambio, un aprendizaje · solo si pasó de verdad",
    });
    expect(kindsOfGroup("brand").find((kind) => kind.value === "opinion")!.hint).toBe("cómo pensás");
    expect(kindsOfGroup("")).toEqual([]);
    for (const kind of Object.values(STORY_KINDS).filter((one) => "onlyIfItHappened" in one))
      expect(kindsOfGroup(kind.purpose).find((one) => one.label === kind.label)!.hint).toContain(
        "solo si pasó de verdad",
      );
  });

  it("keeps the kind when the group still has it and empties it otherwise", () => {
    expect(kindAfterGroupChange("behind_scenes", "brand")).toBe("behind_scenes");
    expect(kindAfterGroupChange("behind_scenes", "sell")).toBe("");
    expect(kindAfterGroupChange("behind_scenes", "")).toBe("");
    expect(kindAfterGroupChange("", "sell")).toBe("");
  });
});

describe("WEEK_GUIDE", () => {
  it("says what goes each day, without dates, from Monday to Sunday", () => {
    expect(WEEK_GUIDE).toEqual([
      { day: "Lunes", plan: "De venta" },
      { day: "Martes", plan: "Vender sin vender" },
      { day: "Miércoles", plan: "De marca" },
      { day: "Jueves", plan: "De venta" },
      { day: "Viernes", plan: "De marca o vender sin vender" },
      { day: "Sábado", plan: "Descanso" },
      { day: "Domingo", plan: "Libre" },
    ]);
  });
});

describe("the request for Claude, with groups and kinds", () => {
  it("lists each kind of the group chosen with what it is, and which go only if they happened", () => {
    const request = storiesRequest({ topic: "", purpose: "sell" });
    expect(request).toContain("strategic_qa (Preguntas y respuestas): responde dudas y objeciones");
    expect(request).toMatch(/testimonial \(Testimonio\)[^\n]*solo si pasó de verdad/);
    expect(request).not.toContain("behind_scenes (");
  });

  it("lists all the groups and kinds when none is chosen, and explains that a question sticker does not decide the group", () => {
    const request = storiesRequest({ topic: "", purpose: "" });
    for (const key of Object.keys(STORY_KINDS)) expect(request).toContain(`${key} (`);
    expect(request).toContain('"kind"');
    expect(request).toMatch(/caja de preguntas[^.]*no define el grupo/i);
  });
});
