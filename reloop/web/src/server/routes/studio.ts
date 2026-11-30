/**
 * The Studio (`/api/studio/*`): stories and carousels. Your Claude builds them with `studio.py`; you mark, comment and
 * approve in `/studio`. An expected error answers its status with `{error}`; anything else, a 500 with the detail.
 */
import type { Context } from "hono";
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { ApiFailure, isPlainObject, jsonBody, queryOf, sendJson, sendJsonStatus, type ReceivedJson } from "../http.ts";
import { onlyOnTheComputer, requireOwner } from "../middleware.ts";
import { cleanPin, colorFor } from "../review-input.ts";
import {
  cleanSlides,
  cleanWorking,
  isPieceId,
  isPieceType,
  isStudioStatus,
  isStudioDate,
  isStudioTime,
  newPiece,
  pieceKey,
  readPiece,
  readVersion,
  saveVersion,
  savePiece,
  slideSnapshot,
  studioFailure,
  studioMeta,
  studioObject,
  studioRow,
  studioStrokes,
  studioText,
  studioWeekday,
  updatePiece,
  withoutInternalFields,
  type Slide,
  type StudioPiece,
} from "../storage/studio.ts";
import { newId } from "../storage/video-meta.ts";
import type { DrawShape, Pin } from "../storage/video-meta.ts";

const now = () => new Date().toISOString();
const MAX_COMMENTS = 200;
const MAX_COPY = 2200;

/** A row's date and time, to sort the list. */
const when = (row: { fecha: string | null; hora: string | null }) => `${row.fecha} ${row.hora}`;

/** The body as an object, or a 400 («El pedido vino vacío o mal armado»). */
function bodyObject(received: ReceivedJson): Record<string, unknown> {
  if (!isPlainObject(received.value)) throw studioFailure("El pedido vino vacío o mal armado");
  return received.value;
}

/** The piece id of the path, or the 404 of an unknown Studio route. */
function pieceIdOf(c: Context<ReloopEnv>): string {
  const eid = c.req.param("eid");
  if (!isPieceId(eid)) throw new ApiFailure(404, { error: "no existe" });
  return eid;
}

/** The piece as the page gets it, or the 409 of two changes at the same time. */
function pieceAnswer(c: Context<ReloopEnv>, piece: StudioPiece | null) {
  if (!piece) throw new ApiFailure(409, { error: "Alguien cambió esto recién: probá de nuevo" });
  return sendJson(c, { pieza: withoutInternalFields(piece) });
}

/** A new comment on a piece. */
export interface StudioCommentSent {
  placa?: number | null;
  text?: string;
  draw?: DrawShape[];
  pin?: Pin | null;
  name?: string;
  via?: "voz" | "revisar";
  resuelto?: boolean;
}

export const studioRoutes = new Hono<ReloopEnv>()
  .use("/api/studio/*", onlyOnTheComputer, requireOwner)
  // ?from=&to=&type= (all optional), sorted by date and time
  .get("/api/studio/pieces", queryOf<{ from?: string; to?: string; type?: string }>(), async (c) => {
    const since = c.req.query("from") || "";
    const until = c.req.query("to") || "";
    const type = c.req.query("type") || "";
    if ((since && !isStudioDate(since)) || (until && !isStudioDate(until)))
      throw studioFailure("Las fechas van como AAAA-MM-DD");
    if (type && !isPieceType(type)) throw studioFailure("El tipo es «historias» o «carrusel»");
    const rows = [];
    let cursor: string | undefined;
    do {
      const page = await c.env.VIDEOS.list({
        prefix: "studio/pieces/",
        ...(cursor ? { cursor } : {}),
        include: ["customMetadata"],
      });
      for (const object of page.objects) {
        const eid = /^studio\/pieces\/(e[a-f0-9]{10})\.json$/.exec(object.key)?.[1];
        const meta = object.customMetadata || {};
        if (!eid) continue;
        if (
          (since && !(String(meta.fecha) >= since)) ||
          (until && !(String(meta.fecha) <= until)) ||
          (type && meta.tipo !== type)
        )
          continue;
        rows.push(studioRow(eid, meta));
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    rows.sort((first, second) => (when(first) < when(second) ? -1 : when(first) > when(second) ? 1 : 0));
    return sendJson(c, { piezas: rows });
  })
  .post("/api/studio/pieces", jsonBody<{ pieza: Record<string, unknown> }>(), async (c) => {
    const sent = studioObject(bodyObject(c.req.valid("json")).pieza, "pieza");
    if (!sent) throw studioFailure("Falta la pieza");
    const id = sent.id == null || sent.id === "" ? `e${newId()}` : String(sent.id);
    if (!isPieceId(id)) throw studioFailure("El id de la pieza no es válido");
    const piece = newPiece(sent, id);
    if (!(await savePiece(c.env, pieceKey(id), piece, studioMeta(piece))))
      throw new ApiFailure(409, { error: "Esa pieza ya existe" });
    await saveVersion(c.env, piece);
    return sendJson(c, { pieza: withoutInternalFields(piece) });
  })
  .get("/api/studio/piece/:eid", async (c) => {
    const piece = await readPiece(c.env, pieceKey(pieceIdOf(c)));
    if (!piece) throw studioFailure("Esa pieza no existe", 404);
    return sendJson(c, { pieza: withoutInternalFields(piece) });
  })
  // {titulo?, fecha?, hora?, estado?, trabajando?, copy?}
  .patch(
    "/api/studio/piece/:eid",
    jsonBody<{
      titulo?: string;
      fecha?: string;
      hora?: string;
      estado?: string;
      trabajando?: { que: string; desde?: string } | null;
      copy?: string;
    }>(),
    async (c) => {
      const eid = pieceIdOf(c);
      const sent = bodyObject(c.req.valid("json"));
      const changes: Partial<StudioPiece> = {};
      if ("titulo" in sent) {
        changes.titulo = studioText(sent.titulo, 200);
        if (!changes.titulo) throw studioFailure("Poné un título");
      }
      if ("fecha" in sent) {
        if (!isStudioDate(sent.fecha)) throw studioFailure("La fecha va como AAAA-MM-DD");
        changes.fecha = sent.fecha;
        changes.dia = studioWeekday(sent.fecha);
      }
      if ("hora" in sent) {
        if (!isStudioTime(sent.hora)) throw studioFailure("La hora tiene que ser HH:MM (por ejemplo 12:00)");
        changes.hora = sent.hora;
      }
      if ("estado" in sent) {
        if (!isStudioStatus(sent.estado)) {
          throw studioFailure("El estado es revisar, hacer_de_nuevo, aprobado o rechazado");
        }
        changes.estado = sent.estado;
      }
      if ("trabajando" in sent) changes.trabajando = cleanWorking(sent.trabajando);
      if ("copy" in sent) {
        if ([...String(sent.copy ?? "")].length > MAX_COPY)
          throw studioFailure("El texto del post pasa los 2200 caracteres");
        changes.copy = String(sent.copy ?? "").trim();
      }
      if (!Object.keys(changes).length) throw studioFailure("No hay nada para cambiar");
      return pieceAnswer(c, await updatePiece(c.env, eid, (piece) => void Object.assign(piece, changes)));
    },
  )
  // {placas, cambio, copy?, titulo?, resolver?: [cid]} → new version to review
  .post(
    "/api/studio/piece/:eid/version",
    jsonBody<{ placas: Partial<Slide>[]; cambio?: string; copy?: string; titulo?: string; resolver?: string[] }>(),
    async (c) => {
      const eid = pieceIdOf(c);
      const sent = bodyObject(c.req.valid("json"));
      const slides = cleanSlides(sent.placas);
      const change = studioText(sent.cambio, 200) || "Cambios";
      const resolved = new Set((Array.isArray(sent.resolver) ? sent.resolver : []).slice(0, 300).map(String));
      if (sent.copy != null && [...String(sent.copy)].length > MAX_COPY)
        throw studioFailure("El texto del post pasa los 2200 caracteres");
      const piece = await updatePiece(c.env, eid, (current) => {
        const at = now();
        current.versiones = Array.isArray(current.versiones) ? current.versiones : [];
        // the old one, if it was not there
        if (!current.versiones.some((version) => version.version === (current.version || 1))) {
          current.versiones.push({
            version: current.version || 1,
            at: current.cambiado || at,
            cambio: "Versión anterior",
            placas: (current.placas || []).map(slideSnapshot),
          });
        }
        current.version = (current.version || 1) + 1;
        current.placas = slides;
        current.estado = "revisar";
        if (sent.copy != null) current.copy = String(sent.copy).trim();
        if (sent.titulo) current.titulo = studioText(sent.titulo, 200) || current.titulo;
        current.versiones.push({ version: current.version, at, cambio: change, placas: slides.map(slideSnapshot) });
        current.versiones = current.versiones.slice(-10);
        for (const comment of current.comentarios || []) {
          if (resolved.has(comment.id)) {
            comment.resuelto = true;
            comment.resuelto_en = current.version;
          }
        }
      });
      if (piece) await saveVersion(c.env, piece);
      return pieceAnswer(c, piece);
    },
  )
  // {version} → a new version with that one's slides
  .post("/api/studio/piece/:eid/revert", jsonBody<{ version: number }>(), async (c) => {
    const eid = pieceIdOf(c);
    const wanted = Math.round(Number(bodyObject(c.req.valid("json")).version));
    const fullVersion = Number.isInteger(wanted) && wanted > 0 ? await readVersion(c.env, eid, wanted) : null;
    const piece = await updatePiece(c.env, eid, (current) => {
      const version = (current.versiones || []).find((each) => each.version === wanted);
      if (!version) throw studioFailure("Esa versión ya no está guardada (guardamos las últimas 10)", 404);
      if (wanted === current.version) throw studioFailure("Ya estás en esa versión");
      // without the full version: the data of the current slide with the same file
      const dataForFile = (file: string) =>
        (current.placas || []).find((slide) => slide.archivo === file)?.datos ?? null;
      const source: Partial<Slide>[] = Array.isArray(fullVersion?.placas) ? fullVersion.placas : version.placas || [];
      const slides: Slide[] = source.map((slide, index) => ({
        n: index + 1,
        rol: slide.rol || "",
        resumen: slide.resumen || "",
        datos: slide.datos ?? (slide.archivo ? dataForFile(slide.archivo) : null),
        archivo: slide.archivo || null,
        mime: slide.mime || null,
        dur: slide.dur ?? null,
        a_mano: slide.a_mano || null,
        fondo: slide.fondo || null,
      }));
      current.version = (current.version || 1) + 1;
      current.placas = slides;
      current.estado = "revisar";
      current.versiones = [
        ...(current.versiones || []),
        {
          version: current.version,
          at: now(),
          cambio: `Volví a la versión ${wanted}`,
          placas: slides.map(slideSnapshot),
        },
      ].slice(-10);
    });
    if (piece) await saveVersion(c.env, piece);
    return pieceAnswer(c, piece);
  })
  // {placa, text, draw, pin, name, via?, resuelto?}
  .post("/api/studio/piece/:eid/comment", jsonBody<StudioCommentSent>(), async (c) => {
    const eid = pieceIdOf(c);
    const sent = bodyObject(c.req.valid("json"));
    const draw = studioStrokes(sent.draw);
    const pin = cleanPin(sent.pin);
    const text = studioText(sent.text, 4000);
    const name = studioText(sent.name, 60) || c.get("user")!.name;
    if (!text && !draw.length && !pin) throw studioFailure("Escribí algo o marcá la placa");
    const slideNumber = sent.placa == null || sent.placa === "" ? null : Math.round(Number(sent.placa));
    if (slideNumber != null && !(slideNumber >= 1 && slideNumber <= 10)) throw studioFailure("Esa placa no existe");
    let commentId = "";
    const piece = await updatePiece(c.env, eid, (current) => {
      if ((current.comentarios || []).length >= MAX_COMMENTS)
        throw studioFailure("Esta pieza ya tiene 200 comentarios: borrá algunos");
      if (slideNumber != null && slideNumber > (current.placas || []).length)
        throw studioFailure("Esa placa no existe");
      commentId = crypto.randomUUID().slice(0, 8);
      (current.comentarios ||= []).push({
        id: commentId,
        version: current.version || 1,
        placa: slideNumber,
        name,
        color: colorFor(current, name, c.get("ownerName")),
        text,
        draw,
        pin,
        at: now(),
        resuelto: sent.resuelto === true,
        via: sent.via === "voz" ? "voz" : "revisar",
      });
    });
    if (!piece) throw new ApiFailure(409, { error: "Alguien cambió esto recién: probá de nuevo" });
    return sendJson(c, { pieza: withoutInternalFields(piece), cid: commentId });
  })
  // {cid, text?, resuelto?}
  .patch(
    "/api/studio/piece/:eid/comment",
    jsonBody<{ cid: string; text?: string; resuelto?: boolean }>(),
    async (c) => {
      const eid = pieceIdOf(c);
      const sent = bodyObject(c.req.valid("json"));
      const commentId = String(sent.cid || "");
      const piece = await updatePiece(c.env, eid, (current) => {
        const comment = (current.comentarios || []).find((each) => each.id === commentId);
        if (!comment) throw studioFailure("Ese comentario ya no está", 404);
        if ("text" in sent) comment.text = studioText(sent.text, 4000);
        if ("resuelto" in sent) comment.resuelto = sent.resuelto === true;
        if (!comment.text && !(comment.draw || []).length && !comment.pin)
          throw studioFailure("El comentario no puede quedar vacío");
        comment.editado = now();
      });
      return pieceAnswer(c, piece);
    },
  )
  .delete("/api/studio/piece/:eid/comment", queryOf<{ cid: string }>(), async (c) => {
    const eid = pieceIdOf(c);
    const commentId = c.req.query("cid") || "";
    const piece = await updatePiece(c.env, eid, (current) => {
      const comments = current.comentarios || [];
      if (!comments.some((each) => each.id === commentId)) return false;
      current.comentarios = comments.filter((each) => each.id !== commentId);
    });
    return pieceAnswer(c, piece);
  })
  .all("/api/studio/*", (c) => sendJsonStatus(c, { error: "no existe" }, 404))
  .onError((caughtError, c) => {
    if (caughtError instanceof ApiFailure) return sendJsonStatus(c, caughtError.body, caughtError.status);
    console.error(`studio: ${c.req.method} ${new URL(c.req.url).pathname} falló`, caughtError);
    return sendJsonStatus(
      c,
      {
        error: "Algo falló en el Estudio: probá de nuevo",
        detalle: String(caughtError?.message || caughtError).slice(0, 200),
      },
      500,
    );
  });
