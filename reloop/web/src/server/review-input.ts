/** What the review pages send, checked and cleaned before saving: drawings, pins, verdicts, «Claude revisa primero» and colors. */
import { DRAWN_TEXT_FIELD, MAX_DRAWN_TEXT_LENGTH } from "../comun/length-limits.ts";
import { isPlainObject } from "./http.ts";
import { withinLimit } from "./storage/document-text.ts";
import type { ClaudeCheck, ClaudeCheckItem, DrawShape, Pin, Zone } from "./storage/video-meta.ts";

const TOOLS: DrawShape["tool"][] = ["pen", "rect", "ellipse", "arrow", "text"];

/** A drawing coordinate, within -0.5…1.5 of the frame. */
const coordinate = (value: unknown) => Math.min(1.5, Math.max(-0.5, Number(value) || 0));

const MAX_COMMENT_LENGTH = 4000;
const MAX_REPLY_LENGTH = 2000;
const MAX_PERSON_NAME_LENGTH = 60;

/** A comment's text (a video's or a Studio piece's), as it was written. A 400 when it is over its limit. */
export const commentText = (text: unknown): string =>
  withinLimit(String(text || ""), MAX_COMMENT_LENGTH, "El comentario");

/** The text of a reply in a comment's thread. A 400 when it is over its limit. */
export const replyText = (text: unknown): string => withinLimit(String(text || ""), MAX_REPLY_LENGTH, "La respuesta");

/** The name of who comments, replies or resolves. A 400 when it is over its limit. */
export const personName = (name: unknown): string =>
  withinLimit(String(name || ""), MAX_PERSON_NAME_LENGTH, "El nombre");

/** Drawings: up to 200 shapes, coordinates within -0.5…1.5 of the frame, a #RRGGBB color (green by default). A 400 for a text over its limit. */
export function cleanDraw(drawing: unknown): DrawShape[] {
  if (!Array.isArray(drawing)) return [];
  const shapes: DrawShape[] = [];
  for (const shape of drawing.slice(0, 200) as Record<string, unknown>[]) {
    const tool = TOOLS.find((name) => name === shape?.tool);
    if (!tool) continue;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(shape.color || "")) ? String(shape.color) : "#22C55E";
    if (tool === "pen") {
      const points = (Array.isArray(shape.pts) ? (shape.pts as unknown[][]) : []).slice(0, 1500);
      shapes.push({
        tool,
        color,
        pts: points.map((point) => [coordinate(point[0]), coordinate(point[1])] as [number, number]),
      });
      continue;
    }
    const box = {
      x1: coordinate(shape.x1),
      y1: coordinate(shape.y1),
      x2: coordinate(shape.x2),
      y2: coordinate(shape.y2),
    };
    shapes.push(
      tool === "text"
        ? {
            tool,
            color,
            ...box,
            text: withinLimit(String(shape.text || ""), MAX_DRAWN_TEXT_LENGTH, DRAWN_TEXT_FIELD),
          }
        : { tool, color, ...box },
    );
  }
  return shapes;
}

/** An anchored comment's point on the frame (0-1), or null. */
export function cleanPin(pin: unknown): Pin | null {
  if (!isPlainObject(pin) || !Number.isFinite(Number(pin.x)) || !Number.isFinite(Number(pin.y))) return null;
  return { x: Math.min(1, Math.max(0, Number(pin.x))), y: Math.min(1, Math.max(0, Number(pin.y))) };
}

/** «good», «bad» or null. */
export const cleanVerdict = (verdict: unknown): "good" | "bad" | null =>
  verdict === "good" || verdict === "bad" ? verdict : null;

const cut = (value: unknown, max: number) => String(value ?? "").slice(0, max);
const seconds = (value: unknown) => Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
const unit = (value: unknown) => Math.min(1, Math.max(0, Number(value) || 0));
const zone = (value: Record<string, unknown>): Zone => ({
  x1: unit(value.x1),
  y1: unit(value.y1),
  x2: unit(value.x2),
  y2: unit(value.y2),
});

/** «Claude revisa primero»: what the computer sends, trimmed and with fixed types (it is small: it weighs nothing). */
export function cleanCheck(body: unknown): ClaudeCheck | null {
  if (!isPlainObject(body) || !Array.isArray(body.items)) return null;
  const items: ClaudeCheckItem[] = (body.items as unknown[])
    .slice(0, 30)
    .filter((item): item is Record<string, unknown> => isPlainObject(item) && !!item.regla)
    .map((item) => ({
      regla: cut(item.regla, 140),
      tipo: item.tipo === "skill" ? "skill" : "auto",
      ok: item.ok === true ? true : item.ok === false ? false : null,
      ...(item.titulo ? { titulo: cut(item.titulo, 140) } : {}),
      tiempos: (Array.isArray(item.tiempos) ? item.tiempos : []).slice(0, 60).map(seconds),
      ...(Array.isArray(item.rangos)
        ? {
            rangos: (item.rangos as unknown[])
              .slice(0, 60)
              .filter(Array.isArray)
              .map((range: unknown[]) => [seconds(range[0]), seconds(range[1])] as [number, number]),
          }
        : {}),
      ...(isPlainObject(item.zona) ? { zona: zone(item.zona) } : {}),
      ...(Array.isArray(item.zonas)
        ? { zonas: (item.zonas as unknown[]).slice(0, 60).map((each) => (isPlainObject(each) ? zone(each) : null)) }
        : {}),
      nota: cut(item.nota, 400),
    }));
  const checkedAt =
    typeof body.checkedAt === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(body.checkedAt)
      ? body.checkedAt
      : new Date().toISOString();
  return {
    checkedAt,
    skill: body.skill ? cut(body.skill, 60) : null,
    reglasRevisadas: !!body.reglasRevisadas,
    cuadros: Math.round(Number(body.cuadros) || 0),
    cortes: Math.round(Number(body.cortes) || 0),
    items,
  };
}

const PALETTE = ["#8B5CF6", "#F97316", "#0EA5E9", "#EC4899", "#EAB308", "#14B8A6", "#EF4444", "#6366F1"];
const OWNER_COLOR = "#22C55E";
const CLAUDE_COLOR = "#F97316";

/**
 * A person's fixed color in a document (`colors`, kept in it): the owner in green, Claude in orange, the rest from
 * the palette.
 *
 * @param document the meta or the piece, whose `colors` gets the new person.
 * @param name who writes.
 * @param ownerName the owner's name.
 * @returns the color.
 */
export function colorFor(document: { colors?: Record<string, string> }, name: unknown, ownerName: string): string {
  const key = String(name || "")
    .trim()
    .toLowerCase();
  const colors = (document.colors ||= {});
  if (!colors[key]) {
    const used = new Set(Object.values(colors));
    colors[key] =
      key === ownerName.toLowerCase()
        ? OWNER_COLOR
        : key === "claude"
          ? CLAUDE_COLOR
          : (PALETTE.find((color) => !used.has(color)) ?? PALETTE[Object.keys(colors).length % PALETTE.length]!);
  }
  return colors[key]!;
}
