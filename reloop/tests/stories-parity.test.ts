// @vitest-environment node
/**
 * What a story may hold is checked twice: by the server (`server/storage/stories.ts`, which refuses a wrong body with its
 * reason) and by `tools/stories.py` (which stops it before saving). If they disagree, Claude is told a story is fine that
 * the server then refuses, or the other way round. Here both read the same bodies: the same limits, the same lists, and
 * for every wrong body the same message.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "../web/src/server/http.ts";
import {
  MAX_FRAME_TEXT_LENGTH,
  MAX_FRAME_VISUAL_LENGTH,
  MAX_POLL_OPTIONS,
  MAX_STICKER_OPTION_LENGTH,
  MAX_STICKER_PROMPT_LENGTH,
  MAX_STORY_FRAMES,
  MAX_STORY_TITLE_LENGTH,
  MAX_STORY_WHY_LENGTH,
  MIN_POLL_OPTIONS,
  RECOMMENDED_FRAMES,
  RECOMMENDED_FRAMES_BY_KIND,
  STICKER_TYPES,
  STORY_KINDS,
  STORY_PURPOSE_HINTS,
  STORY_PURPOSES,
  STORY_STATUSES,
} from "../web/src/server/storage/stories-limits.ts";
import { replacedStory, type Story } from "../web/src/server/storage/stories.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

const frame = (fields: Record<string, unknown> = {}) => ({ visual: "Algo que se ve", ...fields });
const withFrames = (frames: unknown) => ({ title: "Una historia", frames });
const withSticker = (sticker: unknown) => withFrames([frame(), frame({ sticker })]);
const duplicate = { id: "aaaaaaaaaaaa", visual: "Uno" };

/** A person can leave a screen to fill in later; Claude proposes its screens written. */
const BLANK_SCREEN = { "pantalla vacía": withFrames([frame(), { visual: "  ", text: "" }]) };

/** Bodies that must be refused, each one with its first problem. */
const WRONG_BODIES: Record<string, unknown> = {
  "no es un objeto": ["una historia"],
  "sin título": { frames: [frame()] },
  "título que no es texto": { title: 5, frames: [frame()] },
  "propósito fuera de lista": { ...withFrames([frame()]), purpose: "vender" },
  "propósito que no es texto": { ...withFrames([frame()]), purpose: ["show"] },
  "tipo de otro grupo": { ...withFrames([frame()]), purpose: "brand", kind: "testimonial" },
  "tipo sin grupo": { ...withFrames([frame()]), kind: "method" },
  "tipo que no es texto": { ...withFrames([frame()]), purpose: "sell", kind: 5 },
  "estado fuera de lista": { ...withFrames([frame()]), status: "hecha" },
  "por qué que no es texto": { ...withFrames([frame()]), why: ["x"] },
  "guion con otra forma": { ...withFrames([frame()]), scriptId: "mi-guion" },
  "guion que no es texto": { ...withFrames([frame()]), scriptId: 5 },
  "sin lista de pantallas": { title: "Una historia" },
  "lista vacía": withFrames([]),
  "demasiadas pantallas": withFrames(Array.from({ length: MAX_STORY_FRAMES + 1 }, () => frame())),
  "pantalla que no es un objeto": withFrames([frame(), "dos"]),
  "lo que se ve no es texto": withFrames([frame({ visual: 5 })]),
  "texto que no es texto": withFrames([frame({ text: ["x"] })]),
  "sticker que no es un objeto": withSticker("poll"),
  "sticker de otro tipo": withSticker({ type: "emoji" }),
  "sticker con tipo que no es texto": withSticker({ type: 5 }),
  "encuesta sin pregunta": withSticker({ type: "poll", prompt: "", options: ["a", "b"] }),
  "caja de preguntas sin pregunta": withSticker({ type: "question" }),
  "enlace con el texto en blanco": withSticker({ type: "link", prompt: " " }),
  "pregunta que no es texto": withSticker({ type: "reply", prompt: 5 }),
  "encuesta con una opción": withSticker({ type: "poll", prompt: "¿?", options: ["a"] }),
  "encuesta con cinco opciones": withSticker({ type: "poll", prompt: "¿?", options: ["a", "b", "c", "d", "e"] }),
  "opciones que no son texto": withSticker({ type: "poll", prompt: "¿?", options: ["a", 5] }),
  "opciones que no son una lista": withSticker({ type: "poll", prompt: "¿?", options: "a" }),
  "opciones en blanco": withSticker({ type: "poll", prompt: "¿?", options: ["a", " "] }),
  "opciones en un sticker que no es encuesta": withSticker({ type: "question", prompt: "¿?", options: ["a", "b"] }),
  "pregunta en una pantalla sin sticker": withSticker({ type: "none", prompt: "algo" }),
  "id de pantalla con otra forma": withFrames([frame({ id: "no-es-un-id" })]),
  "id de pantalla repetido": withFrames([duplicate, { ...duplicate, visual: "Dos" }]),
  "archivo que no es un objeto": withFrames([frame({ media: "foto.png" })]),
  "archivo con un id que no es uno": withFrames([frame({ media: { id: "corto" } })]),
  "archivo sin id": withFrames([frame({ media: {} })]),
  "título largo": { ...withFrames([frame()]), title: "x".repeat(MAX_STORY_TITLE_LENGTH + 1) },
  "por qué largo": { ...withFrames([frame()]), why: "y".repeat(MAX_STORY_WHY_LENGTH + 1) },
  "lo que se ve largo": withFrames([frame(), frame({ visual: "v".repeat(MAX_FRAME_VISUAL_LENGTH + 1) })]),
  "texto de pantalla largo": withFrames([frame({ text: "línea\n".repeat(MAX_FRAME_TEXT_LENGTH) })]),
  "pregunta larga": withSticker({ type: "question", prompt: "p".repeat(MAX_STICKER_PROMPT_LENGTH + 1) }),
  "pregunta larga en una pantalla sin sticker": withSticker({ prompt: "p".repeat(MAX_STICKER_PROMPT_LENGTH + 1) }),
  "opción larga, contada desde la primera aunque haya una en blanco": withSticker({
    type: "poll",
    prompt: "¿?",
    options: ["a", " ", "o".repeat(MAX_STICKER_OPTION_LENGTH + 1)],
  }),
  "título largo por sus emojis (cada uno cuenta como 2 o más)": {
    ...withFrames([frame()]),
    title: "👨‍👩‍👧".repeat(MAX_STORY_TITLE_LENGTH / 8 + 1),
  },
  "título largo con medio emoji": { ...withFrames([frame()]), title: "\ud83d".repeat(MAX_STORY_TITLE_LENGTH + 1) },
  "título que es solo espacios raros": { ...withFrames([frame()]), title: "\ufeff\u00a0\u3000" },
  // JavaScript does not take these for spaces and Python does: they count
  "título largo por caracteres que no son espacios": {
    ...withFrames([frame()]),
    title: "x\u0085\u001c".repeat(MAX_STORY_TITLE_LENGTH / 2),
  },
};

/** Bodies both must accept. */
const GOOD_BODIES: Record<string, unknown> = {
  mínima: withFrames([frame()]),
  completa: {
    title: "Una historia",
    purpose: "sell",
    kind: "strategic_qa",
    status: "ready",
    why: "Porque lleva un pedido",
    scriptId: "20261208-120000",
    frames: [
      frame({
        id: "aaaaaaaaaaaa",
        text: "Con\nvarias líneas",
        sticker: { type: "poll", prompt: "¿?", options: ["a", "b", "c", "d"] },
      }),
      frame({ sticker: { type: "link", prompt: "Mirá" } }),
      { text: "Solo texto" },
      { sticker: { type: "question", prompt: "¿Y vos?" } },
      { media: { id: "b".repeat(32) }, visual: "" },
    ],
  },
  "con vacíos que significan «sin elegir»": {
    ...withFrames([frame({ id: "", sticker: null, media: null, text: null })]),
    purpose: "",
    status: null,
    why: null,
    scriptId: "",
  },
  "justo en los límites": {
    title: "x".repeat(MAX_STORY_TITLE_LENGTH),
    why: "y".repeat(MAX_STORY_WHY_LENGTH),
    frames: Array.from({ length: MAX_STORY_FRAMES }, () =>
      frame({
        visual: "v".repeat(MAX_FRAME_VISUAL_LENGTH),
        text: "t".repeat(MAX_FRAME_TEXT_LENGTH),
        sticker: {
          type: "poll",
          prompt: "p".repeat(MAX_STICKER_PROMPT_LENGTH),
          options: ["a", "b"].map((letter) => letter.repeat(MAX_STICKER_OPTION_LENGTH)),
        },
      }),
    ),
  },
  "justo en el límite con emojis": { ...withFrames([frame()]), title: "😀".repeat(MAX_STORY_TITLE_LENGTH / 2) },
  "en el límite una vez sacados los espacios que sobran": {
    title: `\ufeff${"x \u3000 ".repeat(MAX_STORY_TITLE_LENGTH / 2)}`,
    why: `${"y".repeat(MAX_STORY_WHY_LENGTH - 3)}  \r\n\r\n\r\n\r\n y  \n`,
    frames: [frame({ text: `a \t ${"t".repeat(MAX_FRAME_TEXT_LENGTH - 2)}\u00a0` })],
  },
};

/** What `tools/stories.py` says of each body (its `check_story`) and its lists and limits. */
function pythonSays(bodies: Record<string, unknown>): {
  errors: Record<string, string[]>;
  purposes: [string, string][];
  kinds: [string, string, string, string, boolean][];
  hints: Record<string, string>;
  statuses: [string, string][];
  stickers: [string, string][];
  limits: Record<string, number>;
  recommended: number[];
  recommendedByKind: Record<string, number[]>;
} {
  const program =
    "import json, sys; sys.path.insert(0, 'tools'); import stories as s; " +
    "bodies = json.load(sys.stdin); " +
    "print(json.dumps({'errors': {name: s.check_story(body) for name, body in bodies.items()}, " +
    "'purposes': list(s.PURPOSES.items()), 'kinds': [[key, *values] for key, values in s.KINDS.items()], 'hints': s.PURPOSE_HINTS, 'statuses': list(s.STATUSES.items()), 'stickers': list(s.STICKERS.items()), " +
    "'limits': {'frames': s.MAX_FRAMES, 'title': s.MAX_TITLE_LENGTH, 'why': s.MAX_WHY_LENGTH, " +
    "'visual': s.MAX_VISUAL_LENGTH, 'text': s.MAX_TEXT_LENGTH, 'prompt': s.MAX_PROMPT_LENGTH, 'option': s.MAX_OPTION_LENGTH, " +
    "'minOptions': s.MIN_POLL_OPTIONS, 'maxOptions': s.MAX_POLL_OPTIONS}, " +
    "'recommended': s.RECOMMENDED_FRAMES, 'recommendedByKind': s.RECOMMENDED_FRAMES_BY_KIND}))";
  return JSON.parse(
    execFileSync(KIT_PYTHON, ["-I", "-c", program], { cwd: KIT_DIR, encoding: "utf8", input: JSON.stringify(bodies) }),
  );
}

const STORED: Story = {
  id: "bbbbbbbbbbbb",
  title: "Guardada",
  purpose: "",
  kind: "",
  status: "idea",
  why: "",
  scriptId: "",
  frames: [],
  feedback: { replies: null, note: "" },
  createdAt: "2026-12-08T09:00:00.000Z",
  updatedAt: "2026-12-08T09:00:00.000Z",
  publishedAt: "",
};

/** The message of the first problem the server finds, or null when it takes the body. */
function serverSays(body: unknown): string | null {
  try {
    // replacing a story is the path that checks and keeps the ids a body brings; a file it names must be uploaded (the
    // server's own check, which the tool cannot make), so the bodies that name one are given it
    const uploaded = new Map([["b".repeat(32), { id: "b".repeat(32), name: "foto.png", type: "image/png", bytes: 5 }]]);
    replacedStory(STORED, body, "2026-12-08T10:00:00.000Z", uploaded);
    return null;
  } catch (caught) {
    if (caught instanceof ApiFailure) return String(caught.body.error);
    throw caught;
  }
}

describe("what tools/stories.py and the server accept of a story", () => {
  const python = pythonSays({ ...WRONG_BODIES, ...GOOD_BODIES, ...BLANK_SCREEN });

  it("share the lists of purposes, statuses and stickers, and the limits", () => {
    expect(
      {
        purposes: python.purposes,
        kinds: python.kinds,
        hints: python.hints,
        statuses: python.statuses,
        stickers: python.stickers,
        limits: python.limits,
        recommended: python.recommended,
        recommendedByKind: python.recommendedByKind,
      },
      "ERROR: una lista o un límite de tools/stories.py no es el del servidor. POR QUÉ: Claude armaría historias que Reloop después rechaza. CÓMO: igualá tools/stories.py con web/src/server/storage/stories-limits.ts.",
    ).toEqual({
      purposes: Object.entries(STORY_PURPOSES),
      kinds: Object.entries(STORY_KINDS).map(([key, kind]) => [
        key,
        kind.purpose,
        kind.label,
        kind.hint,
        "onlyIfItHappened" in kind,
      ]),
      hints: STORY_PURPOSE_HINTS,
      statuses: Object.entries(STORY_STATUSES),
      stickers: Object.entries(STICKER_TYPES),
      limits: {
        frames: MAX_STORY_FRAMES,
        title: MAX_STORY_TITLE_LENGTH,
        why: MAX_STORY_WHY_LENGTH,
        visual: MAX_FRAME_VISUAL_LENGTH,
        text: MAX_FRAME_TEXT_LENGTH,
        prompt: MAX_STICKER_PROMPT_LENGTH,
        option: MAX_STICKER_OPTION_LENGTH,
        minOptions: MIN_POLL_OPTIONS,
        maxOptions: MAX_POLL_OPTIONS,
      },
      recommended: [RECOMMENDED_FRAMES.min, RECOMMENDED_FRAMES.max],
      recommendedByKind: Object.fromEntries(
        Object.entries(RECOMMENDED_FRAMES_BY_KIND).map(([kind, { min, max }]) => [kind, [min, max]]),
      ),
    });
  });

  it.each(Object.keys(GOOD_BODIES))("both take a body that is %s", (name) => {
    expect([name, python.errors[name], serverSays(GOOD_BODIES[name])]).toEqual([name, [], null]);
  });

  it("only stories.py refuses a blank screen", () => {
    expect(
      serverSays(BLANK_SCREEN["pantalla vacía"]),
      "ERROR: el servidor rechaza una pantalla vacía. POR QUÉ: una historia hecha a mano empieza en blanco. CÓMO: cleanFrames en web/src/server/storage/stories.ts.",
    ).toBeNull();
    expect(
      python.errors["pantalla vacía"],
      "ERROR: stories.py acepta una pantalla vacía. POR QUÉ: Claude propone las pantallas escritas. CÓMO: check_frame en tools/stories.py.",
    ).toEqual(["La pantalla 2 está vacía: necesita qué se ve, un texto, un sticker o un archivo"]);
  });

  it.each(Object.keys(WRONG_BODIES))("both refuse a body with %s, with the same words", (name) => {
    const server = serverSays(WRONG_BODIES[name]);
    expect(
      server,
      `ERROR: el servidor aceptó «${name}». POR QUÉ: stories.py lo frena y Claude no podría guardarlo. CÓMO: igualá web/src/server/storage/stories.ts con tools/stories.py.`,
    ).not.toBeNull();
    expect(
      python.errors[name]?.[0],
      `ERROR: stories.py no dice lo mismo que el servidor con «${name}». POR QUÉ: Claude ve un mensaje distinto según por dónde guarde. CÓMO: igualá check_story (tools/stories.py) con storage/stories.ts.`,
    ).toBe(server);
  });
});
