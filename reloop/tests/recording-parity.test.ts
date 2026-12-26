// @vitest-environment node
/** Python and the API must accept the same resources, file types and limits, and explain rejections alike. */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "../web/src/server/http.ts";
import {
  MAX_FOLLOW_UP_QUESTION_LENGTH,
  MAX_HOOK_NUMBER,
  MAX_RESOURCE_FILES,
  MAX_RESOURCE_FILE_BYTES,
  MAX_RESOURCE_FILE_NAME_LENGTH,
  MAX_SHARE_MESSAGE_LENGTH,
  RESOURCE_FILE_TYPES,
} from "../web/src/server/storage/recording-limits.ts";
import { fileIdOf, sniffFileType } from "../web/src/server/storage/script-files.ts";
import { resourcesOf } from "../web/src/server/storage/script-resources.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

const WRONG_RESOURCES: Record<string, unknown> = {
  "un texto en vez de un objeto": "x",
  "un mensaje que no es texto": { mensaje: 4 },
  "una pregunta que es una lista": { pregunta: ["x"] },
  "un mensaje larguísimo": { mensaje: "m".repeat(MAX_SHARE_MESSAGE_LENGTH + 1) },
  "una pregunta larguísima": { pregunta: "q".repeat(MAX_FOLLOW_UP_QUESTION_LENGTH + 1) },
  "archivos que no es una lista": { archivos: "guia.pdf" },
  "demasiados archivos": {
    archivos: Array.from({ length: MAX_RESOURCE_FILES + 1 }, (_, n) => ({ id: String(n).padStart(32, "a") })),
  },
};

const GOOD_RESOURCES: Record<string, unknown> = {
  "null entero, que lo vacía": null,
  "justo en los límites": {
    mensaje: `${"m".repeat(MAX_SHARE_MESSAGE_LENGTH)}\n\n`,
    pregunta: "q".repeat(MAX_FOLLOW_UP_QUESTION_LENGTH),
  },
  "con vacíos que significan «ninguno»": { archivos: null, mensaje: null, pregunta: "" },
};

/** The first reason for rejecting a resource, or null for a valid one. */
function serverSays(check: () => unknown): string | null {
  try {
    check();
    return null;
  } catch (caught) {
    if (caught instanceof ApiFailure) return String(caught.body.error);
    throw caught;
  }
}

const FILES: Record<string, number[]> = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2],
  jpeg: [0xff, 0xd8, 0xff, 0xe0, 9],
  gif: [...new TextEncoder().encode("GIF89a"), 1, 0],
  webp: [...new TextEncoder().encode("RIFF"), 4, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")],
  pdf: [...new TextEncoder().encode("%PDF-1.4 prueba")],
  html: [...new TextEncoder().encode("<!doctype html><script>1</script>")],
  svg: [...new TextEncoder().encode("<svg onload=alert(1)></svg>")],
  vacío: [],
};

interface PythonAnswer {
  resources: Record<string, string[]>;
  numbers: Record<string, number>;
  types: Record<string, string[]>;
  files: Record<string, { type: string | null; id: string }>;
}

/** What the tool says of each body, its limits and types, and of each file's bytes. */
function pythonSays(): PythonAnswer {
  const program =
    "import json, sys; sys.path.insert(0, 'tools'); import preproduction as p; " +
    "data = json.load(sys.stdin); " +
    "print(json.dumps({" +
    "'resources': {name: p.resources_errors({'recursos': body}) for name, body in data['resources'].items()}, " +
    "'numbers': {'hook': p.MAX_HOOK_NUMBER, 'message': p.MAX_SHARE_MESSAGE_LENGTH, " +
    "'question': p.MAX_FOLLOW_UP_QUESTION_LENGTH, 'files': p.MAX_RESOURCE_FILES, 'bytes': p.MAX_RESOURCE_FILE_BYTES, " +
    "'name': p.MAX_RESOURCE_FILE_NAME_LENGTH}, " +
    "'types': {kind: list(extensions) for kind, extensions in p.RESOURCE_FILE_TYPES.items()}, " +
    "'files': {name: {'type': p.sniff_file_type(bytes(content)), 'id': p.file_id_of(bytes(content))} " +
    "for name, content in data['files'].items()}}))";
  return JSON.parse(
    execFileSync(KIT_PYTHON, ["-I", "-c", program], {
      cwd: KIT_DIR,
      encoding: "utf8",
      input: JSON.stringify({
        resources: { ...WRONG_RESOURCES, ...GOOD_RESOURCES },
        files: FILES,
      }),
    }),
  );
}

describe("script and resource limits shared by tools/preproduction.py and the server", () => {
  const python = pythonSays();

  it("share the limits and the types of file", () => {
    expect(python.numbers).toEqual({
      hook: MAX_HOOK_NUMBER,
      message: MAX_SHARE_MESSAGE_LENGTH,
      question: MAX_FOLLOW_UP_QUESTION_LENGTH,
      files: MAX_RESOURCE_FILES,
      bytes: MAX_RESOURCE_FILE_BYTES,
      name: MAX_RESOURCE_FILE_NAME_LENGTH,
    });
    expect(python.types).toEqual(Object.fromEntries(Object.entries(RESOURCE_FILE_TYPES)));
  });

  it.each(Object.keys(GOOD_RESOURCES))("both take resources that are %s", (name) => {
    expect([name, python.resources[name], serverSays(() => resourcesOf(GOOD_RESOURCES[name], undefined))]).toEqual([
      name,
      [],
      null,
    ]);
  });

  it.each(Object.keys(WRONG_RESOURCES))("both refuse resources with %s, with the same words", (name) => {
    const server = serverSays(() => resourcesOf(WRONG_RESOURCES[name], undefined));
    expect(
      server,
      `ERROR: el servidor aceptó «${name}» en recursos. CÓMO: storage/script-resources.ts.`,
    ).not.toBeNull();
    // too many files is said by the tool where it reads the files (local_resource_files), the rest by resources_errors
    if (name === "demasiados archivos") return;
    expect(
      python.resources[name]?.[0],
      `ERROR: preproduction.py no dice lo mismo que el servidor con «${name}». POR QUÉ: Claude ve un mensaje distinto según por dónde guarde. CÓMO: igualá resources_errors (tools/preproduction.py) con storage/script-resources.ts.`,
    ).toBe(server);
  });

  it.each(Object.keys(FILES))("both find the same type and the same id in a file that is %s", async (name) => {
    const bytes = Uint8Array.from(FILES[name]!);
    expect(
      python.files[name],
      `ERROR: preproduction.py y el servidor no ven lo mismo en un archivo «${name}». POR QUÉ: el tool dejaría pasar (o frenaría) lo que el servidor rechaza (o acepta), o el id no coincidiría y se subiría dos veces. CÓMO: igualá sniff_file_type y file_id_of (tools/preproduction.py) con sniffFileType y fileIdOf (web/src/server/storage/script-files.ts).`,
    ).toEqual({ type: sniffFileType(bytes), id: await fileIdOf(bytes) });
  });
});
