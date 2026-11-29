/**
 * The pure rules of the video page (`web/src/app/routes/video/model/`): how it writes times, what the owner's settings
 * allow, how the transcript splits into sentences, what «Copiar para Claude» copies, which videos «Anterior» and
 * «Siguiente» go through, what the keyboard does and where a drawing lands on the video.
 */
import { describe, expect, it } from "vitest";
import { feedbackForClaude, type VideoFeedback } from "../../web/src/app/routes/video/model/claude-feedback.ts";
import { fitFrame, shapeParts } from "../../web/src/app/routes/video/model/drawing.ts";
import { folderSequence, savedSequence } from "../../web/src/app/routes/video/model/folder-sequence.ts";
import { shortcutFor } from "../../web/src/app/routes/video/model/shortcuts.ts";
import { currentSentenceIndex, sentencesOf } from "../../web/src/app/routes/video/model/sentences.ts";
import { clockTime, durationText, initials, timecode } from "../../web/src/app/routes/video/model/time.ts";
import {
  colorForName,
  commentCounts,
  framesPerSecond,
  shareSettings,
  type VideoMeta,
} from "../../web/src/app/routes/video/model/video-meta.ts";

const meta = (fields: Partial<VideoMeta> = {}): VideoMeta => ({ vid: "abcdef0123", title: "Video", ...fields });

describe("tiempos", () => {
  it("timecode: horas, minutos, segundos y cuadro, con los cuadros del video", () => {
    expect(timecode(0, 25)).toBe("00:00:00:00");
    expect(timecode(61.5, 25)).toBe("00:01:01:12");
    expect(timecode(3725.04, 25)).toBe("01:02:05:01");
    expect(timecode(-3, 30)).toBe("00:00:00:00");
  });

  it("clockTime y durationText: lo que dicen los controles y el menú de velocidad", () => {
    expect(clockTime(0)).toBe("0:00");
    expect(clockTime(75.9)).toBe("1:15");
    expect(durationText(42.4)).toBe("42 s");
    expect(durationText(125)).toBe("2 min 05 s");
  });

  it("initials: hasta dos letras en mayúscula", () => {
    expect(initials("guido modarelli")).toBe("GM");
    expect(initials("Ana")).toBe("A");
    expect(initials("  ")).toBe("");
  });
});

describe("la meta del video", () => {
  it("shareSettings: sin ajustes, todo permitido; cada ajuste en false lo cierra", () => {
    expect(shareSettings(meta())).toEqual({ tx: true, com: true, dl: true });
    expect(shareSettings(meta({ ajustes: { tx: false, com: true, dl: false } }))).toEqual({
      tx: false,
      com: true,
      dl: false,
    });
  });

  it("framesPerSecond: el del video, o 25 para un mp4 sin cámara y 30 para lo grabado", () => {
    expect(framesPerSecond(meta({ fps: 24 }))).toBe(24);
    expect(framesPerSecond(meta({ type: "video/mp4" }))).toBe(25);
    expect(framesPerSecond(meta({ type: "video/webm" }))).toBe(30);
  });

  it("commentCounts: cuántos hay y cuántos quedan pendientes", () => {
    const comments = [
      { id: "a", name: "Ana", t: 1, resolved: true },
      { id: "b", name: "Ana", t: 2 },
    ];
    expect(commentCounts(meta({ comments }))).toEqual({ total: 2, pending: 1 });
  });

  it("colorForName: el color guardado, el verde para el dueño y si no el primero libre de la paleta", () => {
    const withColors = meta({ colors: { ana: "#8B5CF6" } });
    expect(colorForName(withColors, "Ana", "Guido")).toBe("#8B5CF6");
    expect(colorForName(withColors, "guido", "Guido")).toBe("#22C55E");
    expect(colorForName(withColors, "Beto", "Guido")).toBe("#F97316");
  });
});

describe("la transcripción", () => {
  const rows = sentencesOf([
    { s: 0, e: 4, t: "Hola. ¿Cómo va?" },
    { s: 4, e: 6, t: "Bien" },
  ]);

  it("parte cada tramo en frases y les reparte el tiempo por largo", () => {
    expect(rows.map((row) => row.text)).toEqual(["Hola.", "¿Cómo va?", "Bien"]);
    expect(rows[0]?.start).toBe(0);
    expect(rows[1]?.start).toBeCloseTo(4 * (6 / 15), 5);
    expect(rows[2]?.start).toBe(4);
  });

  it("currentSentenceIndex: la última frase que ya empezó, o -1 antes de la primera", () => {
    expect(currentSentenceIndex(rows, 0)).toBe(0);
    expect(currentSentenceIndex(rows, 4.5)).toBe(2);
    expect(currentSentenceIndex(sentencesOf([{ s: 2, e: 3, t: "Tarde" }]), 0)).toBe(-1);
  });
});

describe("Copiar para Claude", () => {
  it("arma el texto con el video, la skill, el estado y cada comentario con su tiempo, ancla, dibujo y respuestas", () => {
    const feedback: VideoFeedback = {
      video: { title: "Reel", url: "http://x/v/abcdef0123", skill_name: "Reel", status: "revisar" },
      comments: [
        {
          author: "Ana",
          when: { at: "00:00:01:00" },
          where: { pin: { x: 0.5, y: 0.25 } },
          drawings: ["rect"],
          verdict: "mal",
          text: "Muy\nlargo",
          resolved: true,
          replies: [{ author: "Claude", text: "Lo corto" }],
        },
        { author: "Beto", when: { from: "00:00:02:00", to: "00:00:03:00" }, drawings: [], text: "Bien", replies: [] },
      ],
    };
    expect(feedbackForClaude(feedback)).toBe(
      [
        'Feedback de "Reel" (http://x/v/abcdef0123)',
        "Skill: Reel · Estado: revisar · 2 comentarios",
        "",
        "1. [00:00:01:00] Ana · ✗ MAL · 📍 x 50% y 25% · dibujo: rect · resuelto",
        "   Muy\n   largo",
        "   ↳ Claude: Lo corto",
        "2. [00:00:02:00 → 00:00:03:00] Beto",
        "   Bien",
      ].join("\n"),
    );
  });
});

describe("Anterior y Siguiente", () => {
  it("usa el recorrido guardado si incluye este video", () => {
    const storage = new Map([["felia_recorrido", JSON.stringify(["a", "b", "c"])]]);
    const reader = { getItem: (key: string) => storage.get(key) ?? null };
    expect(savedSequence("b", [reader])).toEqual(["a", "b", "c"]);
    expect(savedSequence("z", [reader])).toBeNull();
  });

  it("si no, los de su misma carpeta: fijados primero y después del más nuevo al más viejo", () => {
    const all = [
      { vid: "a", folder: "f", created: "2026-01-01" },
      { vid: "b", folder: "f", created: "2026-03-01" },
      { vid: "c", folder: "otra", created: "2026-04-01" },
      { vid: "d", folder: "f", created: "2026-02-01", pinnedAt: "2026-05-01" },
    ];
    expect(folderSequence(all, "a")).toEqual(["d", "b", "a"]);
    expect(folderSequence(all, "x")).toBeNull();
  });
});

/** A key press with no modifiers unless given. */
const key = (text: string, modifiers: Partial<KeyboardEventInit> = {}) => ({
  key: text,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe("atajos de teclado", () => {
  it("las letras de la ayuda, en mayúscula o minúscula", () => {
    expect(shortcutFor(key("q"), true)).toEqual({ action: "in" });
    expect(shortcutFor(key("E"), true)).toEqual({ action: "out" });
    expect(shortcutFor(key("w"), true)).toEqual({ action: "cycleVerdict" });
    expect(shortcutFor(key("r"), true)).toEqual({ action: "tool", tool: "rect" });
    expect(shortcutFor(key("o"), true)).toEqual({ action: "tool", tool: "ellipse" });
    expect(shortcutFor(key("s"), true)).toEqual({ action: "playPause" });
    expect(shortcutFor(key("a"), true)).toEqual({ action: "shuttle", direction: -1 });
    expect(shortcutFor(key("l"), true)).toEqual({ action: "shuttle", direction: 1 });
    expect(shortcutFor(key("v"), true)).toEqual({ action: "fillWindow" });
    expect(shortcutFor(key("?"), true)).toEqual({ action: "help" });
    expect(shortcutFor(key("ArrowRight"), true)).toEqual({ action: "frame", direction: 1 });
    expect(shortcutFor(key(" "), true)).toEqual({ action: "togglePlay" });
  });

  it("[ ] y Shift+← → pasan de video; ⌘Z o Ctrl+Z deshace", () => {
    expect(shortcutFor(key("]"), true)).toEqual({ action: "navigate", direction: 1 });
    expect(shortcutFor(key("[", { altKey: true }), true)).toEqual({ action: "navigate", direction: -1 });
    expect(shortcutFor(key("ArrowLeft", { shiftKey: true }), true)).toEqual({ action: "navigate", direction: -1 });
    expect(shortcutFor(key("z", { metaKey: true }), true)).toEqual({ action: "undo" });
    expect(shortcutFor(key("z", { ctrlKey: true }), true)).toEqual({ action: "undo" });
  });

  it("con los comentarios cerrados no marca entrada, salida ni veredicto", () => {
    expect(shortcutFor(key("q"), false)).toBeNull();
    expect(shortcutFor(key("w"), false)).toBeNull();
    expect(shortcutFor(key("s"), false)).toEqual({ action: "playPause" });
  });

  it("con otra tecla modificadora no hace nada", () => {
    expect(shortcutFor(key("q", { metaKey: true }), true)).toBeNull();
    expect(shortcutFor(key("x"), true)).toBeNull();
  });
});

describe("dibujos", () => {
  it("fitFrame: el cuadro real del video dentro del reproductor, sin las franjas negras", () => {
    expect(fitFrame(400, 400, 16 / 9)).toEqual({ left: 0, top: 87.5, width: 400, height: 225 });
    expect(fitFrame(400, 400, 9 / 16)).toEqual({ left: 87.5, top: 0, width: 225, height: 400 });
  });

  it("shapeParts: cada herramienta se dibuja en píxeles del cuadro", () => {
    const [rect] = shapeParts({ tool: "rect", color: "#EF4444", x1: 0.5, y1: 0.5, x2: 0.25, y2: 0.25 }, 200, 100);
    expect(rect).toMatchObject({ tag: "rect", attributes: { x: 50, y: 25, width: 50, height: 25, stroke: "#EF4444" } });
    const arrow = shapeParts({ tool: "arrow", color: "#22C55E", x1: 0, y1: 0, x2: 1, y2: 0 }, 200, 100);
    expect(arrow.map((part) => part.tag)).toEqual(["line", "polygon"]);
    const [pen] = shapeParts(
      {
        tool: "pen",
        color: "#000",
        pts: [
          [0, 0],
          [0.5, 1],
        ],
      },
      200,
      100,
    );
    expect(pen?.attributes.points).toBe("0,0 100,100");
    const [text] = shapeParts({ tool: "text", color: "#000", x1: 0.5, y1: 0.5, text: "Hola" }, 200, 100);
    expect(text).toMatchObject({ tag: "text", text: "Hola", attributes: { x: 100, y: 50 } });
  });
});
