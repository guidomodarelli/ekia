// @vitest-environment node
/**
 * The texts Claude sends with `tools/reloop.py`, `tools/scale.py` and `tools/studio.py` are measured twice: by the tool,
 * before it draws, uploads or changes anything, and by the server. Here both read the same texts: one just at its limit
 * goes in both and a longer one is refused by both with the same words.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "../web/src/server/http.ts";
import { replyText } from "../web/src/server/review-input.ts";
import { folderName } from "../web/src/server/storage/folders.ts";
import { cleanMark } from "../web/src/server/storage/pauses.ts";
import { cleanChatLink, combinationName } from "../web/src/server/storage/scale-boards.ts";
import { cleanWorking, newPiece, versionChange } from "../web/src/server/storage/studio.ts";
import { videoTitle } from "../web/src/server/storage/video-meta.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

const PAUSE_ID = "p8e9e40e389";
const piece = (fields: object) => newPiece({ tipo: "carrusel", fecha: "2026-12-21", ...fields }, "e0123456789");
const mark = (fields: object) => cleanMark({ id: PAUSE_ID, decision: "keep", author: "claude", ...fields });

/** Each text: its limit, what the server does with it and what the tool runs before sending it. `character`: what fills it. `asIs`: the spaces around it count. */
interface SentText {
  limit: number;
  server: (text: string) => unknown;
  python: string;
  character?: string;
  asIs?: true;
}
const SENT_TEXTS: Record<string, SentText> = {
  "la respuesta a un comentario": { limit: 2000, server: replyText, python: "reloop.reply_text(text)", asIs: true },
  "el nombre de una carpeta": { limit: 60, server: folderName, python: "reloop.folder_name(text)" },
  "la nota de una pausa": {
    limit: 1000,
    server: (note) => mark({ note }),
    python: `reloop.pause_note('${PAUSE_ID}', text)`,
    asIs: true,
  },
  "quién marca una pausa": {
    limit: 60,
    server: (author) => mark({ author }),
    python: `reloop.pause_author('${PAUSE_ID}', text)`,
  },
  "el nombre de una variante": { limit: 120, server: combinationName, python: "scale.combination_name(text)" },
  "el nombre del chat": {
    limit: 80,
    server: (nombre) => cleanChatLink({ link: "https://claude.ai/a", nombre }),
    python: "scale._chat('https://claude.ai/a', text)",
  },
  "el link del chat": { limit: 300, server: (link) => cleanChatLink({ link }), python: "scale._chat(text)" },
  "el título de una pieza": {
    limit: 200,
    server: (titulo) => piece({ titulo }),
    python: "studio.piece_texts(text, '', {})",
  },
  "el título de un video": { limit: 200, server: videoTitle, python: "reloop.video_title(text)", asIs: true },
  "el tema de una pieza": {
    limit: 500,
    server: (tema) => piece({ tema }),
    python: "studio.piece_texts('Una pieza', text, {})",
  },
  "el texto del post": {
    limit: 2200,
    server: (copy) => piece({ copy }),
    python: "studio.config_texts({'copy': text})",
    character: "😀",
  },
  "lo que va a mano en una placa": {
    limit: 60,
    server: (a_mano) => piece({ placas: [{}, { a_mano }] }),
    python: "studio.config_texts({'placas': [{}, {'sticker': text}]})",
  },
  "el cambio de una versión": { limit: 200, server: versionChange, python: "studio.version_change(text)" },
  "lo que se está haciendo": {
    limit: 120,
    server: (que) => cleanWorking({ que }),
    python: "studio.working_text(text)",
  },
};
const textOf = ({ character = "x", asIs }: SentText, length: number) =>
  `${asIs ? "" : "  "}${character.repeat(length)}`;

function serverSays({ server }: SentText, text: string): string | null {
  try {
    server(text);
    return null;
  } catch (caught) {
    if (caught instanceof ApiFailure) return String(caught.body.error);
    throw caught;
  }
}

/** What each tool answers to a text at its limit and to one a character longer: `null` when it goes. */
function pythonSays(): Record<string, [string | null, string | null]> {
  const program = [
    "import json, sys",
    "sys.path.insert(0, 'tools')",
    "import reloop, scale, studio",
    "def said(expression, text):",
    "    try:",
    "        eval(expression, {'reloop': reloop, 'scale': scale, 'studio': studio, 'text': text})",
    "    except SystemExit as refusal:",
    "        return str(refusal)",
    "print(json.dumps({name: [said(expression, text) for text in texts]",
    "                  for name, (expression, texts) in json.load(sys.stdin).items()}))",
  ].join("\n");
  const asked = Object.fromEntries(
    Object.entries(SENT_TEXTS).map(([name, sent]) => [
      name,
      [sent.python, [textOf(sent, sent.limit), textOf(sent, sent.limit + 1)]],
    ]),
  );
  return JSON.parse(
    execFileSync(KIT_PYTHON, ["-I", "-c", program], { cwd: KIT_DIR, encoding: "utf8", input: JSON.stringify(asked) }),
  );
}

describe("how long the texts the tools send may be, for the tools and for the server", () => {
  const python = pythonSays();

  it.each(Object.entries(SENT_TEXTS))("both take %s at its limit and refuse a longer one alike", (name, sent) => {
    const refusal = serverSays(sent, textOf(sent, sent.limit + 1));
    expect(
      [serverSays(sent, textOf(sent, sent.limit)), refusal],
      `ERROR: el servidor no mide «${name}» contra su límite. POR QUÉ: cortarlo en silencio pierde texto. CÓMO: withinLimit en web/src/server/.`,
    ).toEqual([null, expect.stringContaining(`${sent.limit + 1} caracteres y se admiten hasta ${sent.limit}`)]);
    expect(
      python[name],
      `ERROR: la herramienta no dice lo mismo que el servidor con «${name}». POR QUÉ: Claude cree que se guardó entero o ve otro motivo. CÓMO: igualá el límite y el nombre en ${sent.python}.`,
    ).toEqual([null, `✗ ${refusal}`]);
  });
});
