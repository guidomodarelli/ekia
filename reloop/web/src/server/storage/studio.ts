/**
 * Studio: stories and carousels. `studio/pieces/<eid>.json` = a piece (eid = "e" + 10 hex), with what the list shows in
 * its customMetadata (listed without opening each one). Your Claude builds them with `tools/studio.py`; the slide files
 * are hidden `v/<id>` (they do not show in the Library). Everything is saved with a conditional put by etag (Claude and
 * two tabs at once do not overwrite each other). Each full version is saved apart in `studio/versions/<eid>/<n>.json`.
 */
import { tooLong } from "../../comun/length-limits.ts";
import type { Bindings } from "../env.ts";
import { ApiFailure, fail, isPlainObject } from "../http.ts";
import { cleanDraw, personName } from "../review-input.ts";
import { withinLimit } from "./document-text.ts";
import type { DrawShape, Pin } from "./video-meta.ts";
import { isVideoId } from "./video-meta.ts";

const WEEKDAYS = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"];
export const STUDIO_STATUSES = ["revisar", "hacer_de_nuevo", "aprobado", "rechazado"] as const;
/** A piece's review status. */
export type StudioStatus = (typeof STUDIO_STATUSES)[number];
/** True for a status the Studio knows. */
export const isStudioStatus = (status: unknown): status is StudioStatus =>
  STUDIO_STATUSES.some((each) => each === status);
const SUBTYPES = ["educativo", "podcast", "inspirado"];
export const PIECE_TYPES = ["historias", "carrusel"] as const;
/** Stories or a carousel. */
export type PieceType = (typeof PIECE_TYPES)[number];
/** True for a piece type. */
export const isPieceType = (type: unknown): type is PieceType => PIECE_TYPES.some((each) => each === type);
/** A piece over this weighs too much for one request: reading and saving 200 KB already costs ~5 ms of CPU. */
const MAX_PIECE_CHARS = 200000;
const UPDATE_ATTEMPTS = 4;
const KEPT_VERSIONS = 10;

/** True for a piece id. */
export const isPieceId = (id: unknown): id is string => typeof id === "string" && /^e[a-f0-9]{10}$/.test(id);
export const isStudioTime = (time: unknown): time is string =>
  typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
export const isStudioDate = (date: unknown): date is string =>
  typeof date === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(date) &&
  !Number.isNaN(Date.parse(`${date}T12:00:00Z`)) &&
  new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date;
/** "2026-11-09" → "lun". */
export const studioWeekday = (date: string) => WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]!;
/** A short label the engine takes from the slide's own data (`datos` has it whole): cut to its room. */
const derivedLabel = (value: unknown, max: number) =>
  String(value ?? "")
    .trim()
    .slice(0, max);
/**
 * A text a person or Claude wrote, without spaces around it.
 *
 * @throws a 400 that names it when it is over its limit.
 */
const writtenText = (value: unknown, max: number, field: string): string =>
  withinLimit(String(value ?? "").trim(), max, field);
/** A piece's title. */
export const pieceTitle = (value: unknown): string => writtenText(value, 200, "El título");
/** What changed in a version. */
export const versionChange = (value: unknown): string => writtenText(value, 200, "El cambio");
/** The post's text. Instagram counts an emoji as one character: so does its limit. */
export function postText(value: unknown): string {
  const text = String(value ?? "").trim();
  const refusal = tooLong(text, 2200, "El texto del post", [...text].length);
  return refusal ? fail(400, refusal) : text;
}
const studioIso = (value: unknown) => {
  const time = Date.parse(String(value));
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};
export const pieceKey = (eid: string) => `studio/pieces/${eid}.json`;
const versionKey = (eid: string, version: number) => `studio/versions/${eid}/${version}.json`;

/** An error for the page: `{error}` with this status (400 by default). */
export const studioFailure = (message: string, status: 400 | 404 | 409 | 413 = 400) =>
  new ApiFailure(status, { error: message });

/** One slide. */
export interface Slide {
  n: number;
  rol: string;
  resumen: string;
  datos: Record<string, unknown> | null;
  archivo: string | null;
  mime: "image/jpeg" | "video/mp4" | null;
  dur: number | null;
  a_mano: string | null;
  fondo: string | null;
}

/** A slide in the light history of versions (the full one is in `studio/versions/`). */
export type SlideSnapshot = Pick<Slide, "n" | "archivo" | "mime" | "dur" | "rol" | "a_mano">;

/** A comment on a piece. */
export interface PieceComment {
  id: string;
  version: number;
  placa: number | null;
  name: string;
  color: string;
  text: string;
  draw: DrawShape[];
  pin: Pin | null;
  at: string;
  resuelto: boolean;
  resuelto_en?: number;
  via: "voz" | "revisar";
  editado?: string;
}

/** A story or a carousel. Fields starting with `_` are never saved (the etag of the read). */
export interface StudioPiece {
  id: string;
  tipo: PieceType;
  subtipo: string | null;
  titulo: string;
  tema: string;
  fecha: string;
  hora: string;
  dia: string;
  proposito: { nombre: string; cta: string; cta_tipo: string | null; palabra: string | null } | null;
  estado: StudioStatus;
  version: number;
  formato: { w: number; h: number; estilo?: string };
  placas: Slide[];
  copy: string;
  referencia: { link: string; usuario: string; laminas: string[] } | null;
  inspiracion: { eid: string | null; texto: string; respuestas: number | null } | null;
  comentarios: PieceComment[];
  versiones: { version: number; at: string; cambio: string; placas: SlideSnapshot[] }[];
  trabajando: { que: string; desde: string } | null;
  ig: { estado?: string; cuando?: string } | null;
  creado: string;
  cambiado: string;
  autor: string;
  colors?: Record<string, string>;
  _etag?: string;
}

/** The piece without the internal fields. */
export function withoutInternalFields(piece: StudioPiece): Omit<StudioPiece, "_etag"> {
  const { _etag: _ignored, ...visible } = piece;
  return visible;
}

/** A metadata value as text ("" for none). */
const asText = (value: unknown) => (value == null ? "" : String(value));
/** Three decimals: 2 px in 1920. */
const roundStroke = (value: number) => Math.round(value * 1000) / 1000;

/** What `/api/studio/pieces` lists without opening each piece (≤ 2 KB). portada = the first slide with an image. */
export function studioMeta(piece: StudioPiece): Record<string, string> {
  const text = asText;
  const slides = piece.placas || [];
  const cover =
    slides.find((slide) => isVideoId(slide.archivo) && slide.mime !== "video/mp4") ||
    slides.find((slide) => isVideoId(slide.archivo));
  return {
    tipo: text(piece.tipo),
    subtipo: text(piece.subtipo),
    titulo: text(piece.titulo).slice(0, 300),
    fecha: text(piece.fecha),
    hora: text(piece.hora),
    estado: text(piece.estado),
    version: text(piece.version),
    n: text(slides.length),
    portada: text(cover?.archivo),
    ig_estado: text(piece.ig?.estado),
    ig_cuando: text(piece.ig?.cuando),
    trabajando: piece.trabajando ? "1" : "",
    a_mano: slides
      .filter((slide) => slide.a_mano)
      .map((slide) => slide.n)
      .join(","),
  };
}

/** A row of the pieces list, from its customMetadata. */
export const studioRow = (id: string, meta: Record<string, string>) => ({
  id,
  // the list metadata is what savePiece wrote from a checked piece
  tipo: isPieceType(meta.tipo) ? meta.tipo : null,
  subtipo: meta.subtipo || null,
  titulo: meta.titulo || "",
  fecha: meta.fecha || null,
  hora: meta.hora || null,
  estado: isStudioStatus(meta.estado) ? meta.estado : null,
  version: Number(meta.version) || 1,
  n: Number(meta.n) || 0,
  portada: meta.portada || null,
  ig_estado: meta.ig_estado || null,
  ig_cuando: meta.ig_cuando || null,
  trabajando: meta.trabajando === "1",
  // the «a mano» slides (null: older piece, without that data)
  a_mano: meta.a_mano == null ? null : meta.a_mano ? meta.a_mano.split(",").map(Number) : [],
});

/** A piece with the etag of its read, or null. */
export async function readPiece(env: Bindings, key: string): Promise<StudioPiece | null> {
  const stored = await env.VIDEOS.get(key);
  if (!stored) return null;
  const piece = await stored.json<StudioPiece>().catch(() => null);
  return piece && typeof piece === "object" ? Object.assign(piece, { _etag: stored.etag }) : null;
}

/** Saves the piece: with its `_etag` only if nobody changed it; without it, only if it does not exist yet. */
export async function savePiece(
  env: Bindings,
  key: string,
  piece: StudioPiece,
  meta: Record<string, string> | null,
): Promise<boolean> {
  const text = JSON.stringify(withoutInternalFields(piece));
  if (text.length > MAX_PIECE_CHARS)
    throw studioFailure("La pieza quedó muy pesada: borrá comentarios o dibujos viejos", 413);
  const saved = await env.VIDEOS.put(key, text, {
    httpMetadata: { contentType: "application/json" },
    ...(meta ? { customMetadata: meta } : {}),
    onlyIf: piece._etag ? { etagMatches: piece._etag } : { etagDoesNotMatch: "*" },
  }).catch((saveError: unknown) => {
    console.warn(`studio:savePiece no se pudo guardar ${key} (otro cambio a la vez)`, saveError);
    return null;
  });
  if (saved) piece._etag = saved.etag;
  return !!saved;
}

/**
 * Read → change → conditional put, {@link UPDATE_ATTEMPTS} attempts. `initial` = the piece already read in this request.
 *
 * @returns the saved piece, or null when someone changed it at the same time every time.
 * @throws a 404 when the piece does not exist, or what `change` throws.
 */
export async function updatePiece(
  env: Bindings,
  eid: string,
  change: (piece: StudioPiece) => false | void,
  initial?: StudioPiece,
): Promise<StudioPiece | null> {
  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
    const piece = (attempt === 0 && initial) || (await readPiece(env, pieceKey(eid)));
    if (!piece) throw studioFailure("Esa pieza no existe", 404);
    if (change(piece) === false) return piece;
    piece.cambiado = new Date().toISOString();
    if (await savePiece(env, pieceKey(eid), piece, studioMeta(piece))) return piece;
  }
  return null;
}

/** Saves the full version apart and keeps the last {@link KEPT_VERSIONS}. */
export async function saveVersion(env: Bindings, piece: StudioPiece): Promise<void> {
  await env.VIDEOS.put(
    versionKey(piece.id, piece.version),
    JSON.stringify({ version: piece.version, placas: piece.placas }),
    {
      httpMetadata: { contentType: "application/json" },
    },
  );
  if (piece.version > KEPT_VERSIONS) {
    await env.VIDEOS.delete(versionKey(piece.id, piece.version - KEPT_VERSIONS)).catch((deleteError: unknown) => {
      console.warn(
        `studio:saveVersion no se pudo borrar la versión ${piece.version - KEPT_VERSIONS} de ${piece.id}`,
        deleteError,
      );
    });
  }
}

/** A full version saved apart, or null. */
export async function readVersion(
  env: Bindings,
  eid: string,
  version: number,
): Promise<{ placas?: Partial<Slide>[] } | null> {
  const stored = await env.VIDEOS.get(versionKey(eid, version));
  return stored ? await stored.json<{ placas?: Partial<Slide>[] }>().catch(() => null) : null;
}

// ---- validation of what the page and the engine send ----
function cleanSlide(sent: unknown, index: number): Slide {
  if (!isPlainObject(sent)) throw studioFailure(`La placa ${index + 1} vino vacía`);
  const file = sent.archivo == null || sent.archivo === "" ? null : String(sent.archivo);
  if (file && !isVideoId(file)) throw studioFailure(`El archivo de la placa ${index + 1} no es válido`);
  const data = sent.datos == null ? null : sent.datos;
  if (data != null && typeof data !== "object")
    throw studioFailure(`Los datos de la placa ${index + 1} tienen que ser un objeto`);
  if (data && JSON.stringify(data).length > 20000)
    throw studioFailure(`Los datos de la placa ${index + 1} pesan más de 20 KB`);
  const duration = sent.dur == null || sent.dur === "" ? null : Number(sent.dur);
  if (duration != null && !(duration > 0 && duration <= 120))
    throw studioFailure(`La duración de la placa ${index + 1} no es válida`);
  return {
    n: index + 1,
    rol: derivedLabel(sent.rol, 40),
    resumen: derivedLabel(sent.resumen, 300),
    datos: data as Record<string, unknown> | null,
    archivo: file,
    mime: sent.mime === "image/jpeg" || sent.mime === "video/mp4" ? sent.mime : file ? "image/jpeg" : null,
    dur: duration == null ? null : Math.round(duration * 100) / 100,
    a_mano: sent.a_mano ? writtenText(sent.a_mano, 60, `La placa ${index + 1}: lo que va a mano`) : null,
    fondo: sent.fondo ? derivedLabel(sent.fondo, 300) : null,
  };
}

/** The slides; the array order rules: n is renumbered 1…N. */
export function cleanSlides(slides: unknown): Slide[] {
  if (!Array.isArray(slides)) throw studioFailure("Faltan las placas");
  if (slides.length > 10) throw studioFailure("Una pieza lleva hasta 10 placas");
  return slides.map(cleanSlide);
}

export const slideSnapshot = (slide: Slide): SlideSnapshot => ({
  n: slide.n,
  archivo: slide.archivo,
  mime: slide.mime,
  dur: slide.dur,
  rol: slide.rol,
  a_mano: slide.a_mano,
});

/** An optional object field: null, or the object; anything else is a 400. */
export function studioObject(value: unknown, field: string): Record<string, unknown> | null {
  if (value == null) return null;
  if (!isPlainObject(value)) throw studioFailure(`«${field}» tiene que ser un objeto`);
  return value;
}

function cleanPurpose(value: unknown): StudioPiece["proposito"] {
  const purpose = studioObject(value, "proposito");
  if (!purpose) return null;
  return {
    nombre: writtenText(purpose.nombre, 80, "El nombre del propósito"),
    cta: writtenText(purpose.cta, 200, "El llamado a la acción"),
    cta_tipo: purpose.cta_tipo === "palabra" || purpose.cta_tipo === "caja" ? purpose.cta_tipo : null,
    palabra: purpose.palabra ? writtenText(purpose.palabra, 30, "La palabra clave") : null,
  };
}

/** «trabajando»: what Claude is doing on the piece, and since when. */
export function cleanWorking(value: unknown): StudioPiece["trabajando"] {
  const working = studioObject(value, "trabajando");
  if (!working) return null;
  const operation = writtenText(working.que, 120, "Lo que se está haciendo");
  if (!operation) throw studioFailure("«trabajando» necesita «que»");
  return { que: operation, desde: studioIso(working.desde) || new Date().toISOString() };
}

/** `POST /api/studio/pieces`: the piece the engine (or the page) builds, checked field by field. */
export function newPiece(sent: Record<string, unknown>, id: string): StudioPiece {
  const type = typeof sent.tipo === "string" ? sent.tipo : "";
  if (!isPieceType(type)) throw studioFailure("El tipo tiene que ser «historias» o «carrusel»");
  if (!isStudioDate(sent.fecha)) throw studioFailure("Falta la fecha (AAAA-MM-DD)");
  const time = sent.hora == null || sent.hora === "" ? (type === "historias" ? "12:00" : "19:00") : sent.hora;
  if (!isStudioTime(time)) throw studioFailure("La hora tiene que ser HH:MM (por ejemplo 12:00)");
  const status = sent.estado == null ? "revisar" : typeof sent.estado === "string" ? sent.estado : "";
  if (!isStudioStatus(status)) throw studioFailure("Ese estado no existe");
  const subtype = sent.subtipo == null || sent.subtipo === "" ? null : String(sent.subtipo);
  if (subtype && !SUBTYPES.includes(subtype)) throw studioFailure("El subtipo es educativo, podcast o inspirado");
  const format = studioObject(sent.formato, "formato");
  const width = Math.round(Number(format?.w));
  const height = Math.round(Number(format?.h));
  const size =
    width >= 100 && width <= 5000 && height >= 100 && height <= 5000
      ? { w: width, h: height }
      : type === "historias"
        ? { w: 1080, h: 1920 }
        : { w: 1080, h: 1350 };
  const carouselStyle =
    type === "carrusel" && ["educativo", "podcast", "exito"].includes(String(format?.estilo))
      ? { estilo: String(format?.estilo) }
      : {};
  const slides = cleanSlides(sent.placas ?? []);
  const reference = studioObject(sent.referencia, "referencia");
  const inspiration = studioObject(sent.inspiracion, "inspiracion");
  const now = new Date().toISOString();
  const purpose = cleanPurpose(sent.proposito);
  return {
    id,
    tipo: type,
    subtipo: subtype,
    titulo: pieceTitle(sent.titulo) || purpose?.nombre || (type === "historias" ? "Historias" : "Carrusel"),
    tema: writtenText(sent.tema, 500, "El tema"),
    fecha: sent.fecha,
    hora: time,
    dia: studioWeekday(sent.fecha),
    proposito: purpose,
    estado: status,
    version: 1,
    formato: { ...size, ...carouselStyle },
    placas: slides,
    copy: postText(sent.copy),
    referencia: reference
      ? {
          link: writtenText(reference.link, 500, "El link de la referencia"),
          usuario: writtenText(reference.usuario, 40, "El usuario de la referencia").replace(/^@+/, ""),
          laminas: (Array.isArray(reference.laminas) ? reference.laminas : [])
            .map(String)
            .filter(isVideoId)
            .slice(0, 20),
        }
      : null,
    inspiracion: inspiration
      ? {
          eid: isPieceId(inspiration.eid) ? inspiration.eid : null,
          texto: writtenText(inspiration.texto, 200, "El texto de la inspiración"),
          respuestas:
            inspiration.respuestas == null || !Number.isFinite(Number(inspiration.respuestas))
              ? null
              : Number(inspiration.respuestas),
        }
      : null,
    comentarios: [],
    versiones: [
      {
        version: 1,
        at: now,
        cambio: versionChange(sent.cambio) || "Primer borrador",
        placas: slides.map(slideSnapshot),
      },
    ],
    trabajando: cleanWorking(sent.trabajando),
    ig: null,
    creado: now,
    cambiado: now,
    autor: personName(sent.autor) || "Claude",
  };
}

/** Like the video drawings, with 3 decimals (2 px in 1920) and up to 1500 pen points per comment: the documents stay small. */
export function studioStrokes(drawing: unknown): DrawShape[] {
  const shapes = cleanDraw(Array.isArray(drawing) ? drawing.slice(0, 50) : drawing);
  const round = roundStroke;
  const total = shapes.reduce((count, shape) => count + (shape.tool === "pen" ? shape.pts.length : 0), 0);
  const step = Math.ceil(total / 1500);
  for (const shape of shapes) {
    if (shape.tool === "pen") {
      const points = shape.pts;
      shape.pts = (
        step > 1 && points.length > 2
          ? points.filter((_, index) => index % step === 0 || index === points.length - 1)
          : points
      ).map(([x, y]) => [round(x), round(y)] as [number, number]);
    } else {
      shape.x1 = round(shape.x1);
      shape.y1 = round(shape.y1);
      shape.x2 = round(shape.x2 ?? 0);
      shape.y2 = round(shape.y2 ?? 0);
    }
  }
  return shapes;
}
