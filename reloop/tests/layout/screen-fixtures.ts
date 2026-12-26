/**
 * The test data of the main screens (`main-screens.ts`): what Reloop's API answers so each screen has something to
 * show. They are the shapes the page tests (`tests/app/*-page.test.tsx`) already use, trimmed to what a screen needs to
 * have a protagonist; the browser answers them (`real-browser.ts`), never a real store.
 */
import { EMPTY_RESOURCES } from "../../web/src/server/storage/script-resources.ts";
import type { FakeRoutes } from "../app/fake-reloop.ts";

const json = (body: unknown) => ({ status: 200, body });

const SCRIPT_ID = "20261128-120000";
const VIDEO_ID = "a000000001";
const IDEA_ID = "aaaaaaaaaaaa";
const SERIES_ID = "bbbbbbbbbbbb";
const STORY_ID = "cccccccccccc";
const CAROUSEL_ID = "e1111111111";

const videos = [
  {
    vid: VIDEO_ID,
    title: "Reel del lunes",
    created: "2026-12-08T10:00:00Z",
    status: "review",
    duration: 68,
    comments: 2,
  },
  { vid: "a000000002", title: "Reel del martes", created: "2026-12-07T10:00:00Z", status: null },
  { vid: "a000000003", title: "Aprobado final", created: "2026-12-06T10:00:00Z", status: "approved" },
];

const script = {
  id: SCRIPT_ID,
  titulo: "Cómo edito un reel en 10 minutos",
  idea: "Contar cómo edito un reel rápido con Claude",
  recursos: EMPTY_RESOURCES,
  descripcion: "",
  ganchos: [{ dice: "Esto cambia todo.", tomas: [{ plano: "medio", lugar: "sillón" }] }],
  variantes: [{ dice: "Nadie te cuenta este truco." }],
  partes: [{ texto: "Primera línea del guion." }, { texto: "Segunda línea. Con dos frases." }],
  cierre: "¿Y vos cuánto tardás?",
  cierres_extra: ["¿Probaste editar así?"],
  pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía" },
  segundos: 30,
  estado: "por grabar",
  editado: 100,
};

const scriptSummary = {
  id: SCRIPT_ID,
  titulo: script.titulo,
  segundos: 30,
  palabras: 20,
  ganchos: 2,
  estado: "por grabar",
  creado: 1,
};

const ideaBase = {
  body: "",
  tags: [],
  status: "new",
  raw: "",
  organizedAt: "2026-12-01T12:00:00.000Z",
  messages: [],
  links: [],
  merges: [],
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
};

const series = {
  id: SERIES_ID,
  title: "Objeciones de los clientes",
  description: "Una objeción por día",
  episodes: [
    { id: "e1e1e1e1e1e1", topic: "«Es caro»", date: "2026-12-10", intent: "vender", shape: "objecion" },
    { id: "e2e2e2e2e2e2", topic: "«No tengo tiempo»", date: "2026-12-11", intent: "", shape: "" },
  ],
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const story = {
  id: STORY_ID,
  title: "Mi día en el taller",
  purpose: "brand",
  kind: "behind_scenes",
  status: "idea",
  why: "Muestra el proceso real",
  scriptId: "",
  frames: [
    {
      id: "fr0000000001",
      visual: "Foto del taller",
      text: "Hoy arrancamos temprano",
      sticker: { type: "none", prompt: "", options: [] },
      media: null,
    },
    {
      id: "fr0000000002",
      visual: "Selfie con café",
      text: "",
      sticker: { type: "none", prompt: "", options: [] },
      media: null,
    },
  ],
  feedback: { replies: null, note: "" },
  createdAt: "2026-12-03T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
  publishedAt: "",
};

const carousel = {
  id: CAROUSEL_ID,
  tipo: "carrusel",
  titulo: "Cinco errores al editar",
  estado: "revisar",
  version: 1,
  copy: "Guardalo para la próxima.",
  trabajando: null,
  placas: [
    { archivo: "a1a1a1a1a1", mime: "image/jpeg", n: 1 },
    { archivo: "a2a2a2a2a2", mime: "image/jpeg", n: 2 },
  ],
  versiones: [{ version: 1, placas: [{ archivo: "a1a1a1a1a1", mime: "image/jpeg" }] }],
  comentarios: [],
};

const STORIES_PIECE_ID = "e2222222222";

/** The piece of «Historias» the Estudio's task opens: its detail, as `GET /api/studio/piece/<id>` answers it. */
const storiesPiece = {
  ...carousel,
  id: STORIES_PIECE_ID,
  tipo: "historias",
  titulo: "Detrás de escena",
  copy: "",
  placas: [
    { archivo: "b1b1b1b1b1", mime: "image/jpeg", n: 1 },
    { archivo: "b2b2b2b2b2", mime: "image/jpeg", n: 2 },
  ],
  versiones: [{ version: 1, placas: [{ archivo: "b1b1b1b1b1", mime: "image/jpeg" }] }],
};

const scaleProjects = [
  {
    id: "mate",
    nombre: "Mate en 30 segundos",
    grupo: "tus",
    oculto: false,
    carpeta: "fold0001",
    modo: "cortes",
    pedido: null,
    fuentes: 1,
  },
];

const scaleBoard = {
  id: "mate",
  nombre: "Mate en 30 segundos",
  campana: "Reel",
  creadora: "Guido",
  quien: "Grabó",
  resumen: "Las mejores tomas del mate.",
  carpeta: "fold0001",
  armador: true,
  modo: "cortes",
  grupos: [
    {
      id: "completo",
      nombre: "Solo cortes",
      largo: "La mejor toma de cada parte",
      como: "De acá salen las piezas.",
      donde: "Reels",
    },
  ],
  fuentes: [
    {
      id: "f1",
      nombre: "Mate en 30 segundos",
      perfume: "Mate en 30 segundos",
      archivo: "Mate · Solo cortes",
      que: "Reel",
      dur: 30,
      mini: "/thumb/c000000001",
      base: "A",
      versiones: { A: { vid: "c000000001", dur: 30 } },
      cortado: "c000000001",
      partes: [
        {
          id: "H1",
          tipo: "hook",
          t: [0, 3],
          d: 3,
          texto: "¿Sabías que el mate se ceba distinto?",
          n: 0,
          play: { A: [0, 3] },
        },
        {
          id: "C1",
          tipo: "cuerpo",
          t: [3, 11],
          d: 8,
          texto: "El agua nunca hierve: ochenta grados.",
          n: 1,
          play: { A: [3, 11] },
        },
        {
          id: "CTA1",
          tipo: "cta",
          t: [11, 15],
          d: 4,
          texto: "Comentá MATE y te mando la guía.",
          n: 2,
          play: { A: [11, 15] },
          organico: true,
        },
      ],
    },
  ],
  videos: [
    {
      code: "mate_a",
      nombre: "Versión A",
      fuente: "f1",
      grupo: "completo",
      receta: ["H1", "C1", "CTA1"],
      campana: "Reel",
    },
  ],
};

/** The routes every screen asks for around its own content (the sidebar, Claude atento, the library's counters). */
const shared: FakeRoutes = {
  "GET /api/me": json({ email: "local", name: "Guido Modarelli" }),
  "GET /api/videos": json(videos),
  "GET /api/folders": json([{ id: "reels", name: "Reels" }]),
  "GET /api/storage": json({ bytes: 1024 ** 3, limit: 10 * 1024 ** 3 }),
  "GET /api/watch": json({ enabled: false, videos: {} }),
  "GET /api/skills": json({ skills: [{ v: "reel", n: "Reel" }] }),
  "GET /api/scale": json([]),
  "GET /api/production/jobs": json({ jobs: [] }),
  "GET /api/preproduction": json({ guiones: [scriptSummary], ritmo: { valor: 2 }, ritmoPorDefecto: 2.7 }),
};

const videoMeta = (comments: unknown[] = []) => ({
  vid: VIDEO_ID,
  title: "Reel del lunes",
  status: "review",
  duration: 68,
  fps: 25,
  type: "video/mp4",
  comments,
});

/** The names of the fixtures each main screen uses (`main-screens.ts`). */
export type ScreenFixture =
  "production" | "library" | "scripts" | "ideas" | "series" | "stories" | "studio" | "scale" | "video" | "lite";

const MEMORY_ID = "45ab7890ab123456";

/**
 * The test data of a main screen, fresh for each page (what a screen saves stays in these routes: the next page starts
 * over).
 *
 * @param fixture which screen's data.
 * @returns the routes the browser answers.
 */
export function screenRoutes(fixture: ScreenFixture): FakeRoutes {
  let currentScript: Record<string, unknown> = { ...script };
  const comments: unknown[] = [];
  let preferences: unknown[] = [
    {
      id: MEMORY_ID,
      text: "No usar zooms",
      source: "Lo pediste en «Sacá los zooms»",
      createdAt: "2026-12-01T11:11:00Z",
    },
  ];
  const byFixture: Record<ScreenFixture, FakeRoutes> = {
    production: {
      ...shared,
      "GET /api/production": () => json({ projects: [], preferences }),
      [`DELETE /api/production/preferences/${MEMORY_ID}`]: () => {
        preferences = [];
        return json({ id: MEMORY_ID });
      },
      "GET /api/production/catalog": json({
        assets: [
          {
            kind: "script",
            key: "script:" + SCRIPT_ID,
            title: script.titulo,
            stage: "record",
            seconds: 30,
            updatedAt: "2026-12-01T11:11:00Z",
            parents: [],
          },
          {
            kind: "video",
            key: "video:" + VIDEO_ID,
            title: "Reel del lunes",
            stage: "approved",
            updatedAt: "2026-12-01T11:11:00Z",
            parents: [],
          },
        ],
        unavailable: [],
      }),
      [`GET /api/outcomes/${VIDEO_ID}`]: json({ history: [], comparable: [] }),
      [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: json(script),
    },
    library: {
      ...shared,
      [`GET /api/meta/${VIDEO_ID}`]: json(videoMeta()),
    },
    scripts: {
      ...shared,
      [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: () => json(currentScript),
      [`POST /api/preproduction/scripts/${SCRIPT_ID}`]: (request) => {
        currentScript = {
          ...currentScript,
          ...(request.json as object),
          editado: Number(currentScript["editado"]) + 1,
        };
        return json(currentScript);
      },
      "GET /api/stories": json({ stories: [] }),
    },
    ideas: {
      ...shared,
      "GET /api/ideas": json({
        ideas: [
          {
            ...ideaBase,
            id: IDEA_ID,
            title: "Errores al grabar con el celu",
            body: "Las tres cosas que más se repiten.",
          },
        ],
      }),
      "POST /api/ideas": (request) =>
        json({ ...ideaBase, id: "dddddddddddd", title: "", ...(request.json as object), organizedAt: null }),
    },
    series: {
      ...shared,
      "GET /api/series": json({ series: [series] }),
      [`GET /api/series/${SERIES_ID}`]: json(series),
    },
    stories: {
      ...shared,
      "GET /api/stories": json({ stories: [story] }),
      [`GET /api/stories/${STORY_ID}`]: json(story),
    },
    studio: {
      ...shared,
      "GET /api/studio/pieces": json({
        piezas: [
          {
            id: CAROUSEL_ID,
            tipo: "carrusel",
            titulo: carousel.titulo,
            estado: "revisar",
            version: 1,
            n: 2,
            portada: "a1a1a1a1a1",
            trabajando: false,
          },
          {
            id: "e2222222222",
            tipo: "historias",
            titulo: "Detrás de escena",
            estado: "revisar",
            version: 1,
            n: 4,
            portada: null,
            trabajando: false,
          },
        ],
      }),
      [`GET /api/studio/piece/${CAROUSEL_ID}`]: json({ pieza: carousel }),
      [`GET /api/studio/piece/${STORIES_PIECE_ID}`]: json({ pieza: storiesPiece }),
    },
    scale: {
      ...shared,
      "GET /api/scale": json(scaleProjects),
      "GET /api/scale/mate": json(scaleBoard),
      "GET /api/scale/mate/render": json({ trabajos: [] }),
      "GET /api/scale-helper": json({ alive: false }),
      "GET /api/styles": json({ styles: [{ v: "reel", n: "Reel" }] }),
    },
    video: {
      ...shared,
      [`GET /api/meta/${VIDEO_ID}`]: () => json(videoMeta(comments)),
      [`POST /api/comment/${VIDEO_ID}`]: (request) => {
        comments.push({ id: "c1", name: "Guido", t: 0, ...(request.json as object) });
        return json(videoMeta(comments));
      },
    },
    lite: {
      ...shared,
      "GET /api/stories": json({ stories: [story] }),
      [`GET /api/stories/${STORY_ID}`]: json(story),
      [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: json(script),
      [`GET /api/meta/${VIDEO_ID}`]: () => json(videoMeta(comments)),
      [`POST /api/comment/${VIDEO_ID}`]: (request) => {
        comments.push({ id: "c1", name: "Guido", t: 0, ...(request.json as object) });
        return json(videoMeta(comments));
      },
    },
  };
  return byFixture[fixture];
}

/** Ids the registry's concrete URLs use. */
export const FIXTURE_IDS = { SCRIPT_ID, VIDEO_ID, STORY_ID } as const;
