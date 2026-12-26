// @vitest-environment node
/**
 * «Para grabar» and «Recursos para compartir» are checked twice: by the server (`storage/recording-plan.ts`,
 * `script-resources.ts`, `script-files.ts`, which refuse a wrong body with their reason) and by `tools/preproduction.py`
 * (which stops it before saving and before uploading anything). If they disagree, Claude is told a script is fine that
 * the server then refuses, or the other way round. Here both read the same bodies and the same file bytes: the same
 * limits and types, the same message for each wrong body, the same type for each file and the same id.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "../web/src/server/http.ts";
import {
  MAX_FOLLOW_UP_QUESTION_LENGTH,
  MAX_HOOK_NUMBER,
  MAX_RECORDING_ITEM_LENGTH,
  MAX_RECORDING_LIST_ITEMS,
  MAX_RECORDING_REASON_LENGTH,
  MAX_RESOURCE_FILES,
  MAX_RESOURCE_FILE_BYTES,
  MAX_RESOURCE_FILE_NAME_LENGTH,
  MAX_SHARE_MESSAGE_LENGTH,
  RESOURCE_FILE_TYPES,
} from "../web/src/server/storage/recording-limits.ts";
import { recordingPlanOf } from "../web/src/server/storage/recording-plan.ts";
import { fileIdOf, sniffFileType } from "../web/src/server/storage/script-files.ts";
import { resourcesOf } from "../web/src/server/storage/script-resources.ts";

const KIT_DIR = resolve(import.meta.dirname, "../..");
const KIT_PYTHON =
  [`${KIT_DIR}/python/Scripts/python.exe`, `${KIT_DIR}/python/bin/python`].find(existsSync) ?? "python3";

/** Bodies of «para_grabar» that must be refused, each one with its first problem. */
const WRONG_PLANS: Record<string, unknown> = {
  "una lista en vez de un objeto": ["x"],
  "un gancho fuera de 1 a 3": { gancho: 4 },
  "un gancho en cero": { gancho: 0 },
  "un gancho que es texto": { gancho: "dos" },
  "un gancho con decimales": { gancho: 1.5 },
  "un gancho verdadero": { gancho: true },
  "un motivo que no es texto": { porque: ["x"] },
  "preparar que es texto": { preparar: "camisa" },
  "preparar con un número": { preparar: ["a", 3] },
  "un motivo larguísimo": { porque: "p".repeat(MAX_RECORDING_REASON_LENGTH + 20) },
  "algo para preparar larguísimo": { preparar: ["a", "  ", "😀".repeat(MAX_RECORDING_ITEM_LENGTH / 2 + 1)] },
  "un paso larguísimo": { orden: ["o".repeat(MAX_RECORDING_ITEM_LENGTH + 1)] },
  "orden con demasiadas cosas": { orden: Array.from({ length: MAX_RECORDING_LIST_ITEMS + 1 }, (_, n) => `paso ${n}`) },
};
const GOOD_PLANS: Record<string, unknown> = {
  "con todo": { gancho: 2, porque: "Va primero", preparar: ["Camisa"], orden: ["Primero el cierre"] },
  "null entero, que lo vacía": null,
  "con vacíos que significan «ninguno»": { gancho: null, porque: null, preparar: [], orden: ["", "  "] },
  "justo en los límites": {
    gancho: MAX_HOOK_NUMBER,
    porque: ` ${"p".repeat(MAX_RECORDING_REASON_LENGTH)}  `,
    preparar: Array.from({ length: MAX_RECORDING_LIST_ITEMS }, () => "i".repeat(MAX_RECORDING_ITEM_LENGTH)),
  },
};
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

/** The first problem the server finds in a plan or in the resources, or null when it takes the body. */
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
  plans: Record<string, string[]>;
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
    "'plans': {name: p.recording_plan_errors({'para_grabar': body}) for name, body in data['plans'].items()}, " +
    "'resources': {name: p.resources_errors({'recursos': body}) for name, body in data['resources'].items()}, " +
    "'numbers': {'hook': p.MAX_HOOK_NUMBER, 'items': p.MAX_RECORDING_LIST_ITEMS, 'item': p.MAX_RECORDING_ITEM_LENGTH, " +
    "'reason': p.MAX_RECORDING_REASON_LENGTH, 'message': p.MAX_SHARE_MESSAGE_LENGTH, " +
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
        plans: { ...WRONG_PLANS, ...GOOD_PLANS },
        resources: { ...WRONG_RESOURCES, ...GOOD_RESOURCES },
        files: FILES,
      }),
    }),
  );
}

describe("what tools/preproduction.py and the server accept of «para_grabar» and «recursos»", () => {
  const python = pythonSays();

  it("share the limits and the types of file", () => {
    expect(python.numbers).toEqual({
      hook: MAX_HOOK_NUMBER,
      items: MAX_RECORDING_LIST_ITEMS,
      item: MAX_RECORDING_ITEM_LENGTH,
      reason: MAX_RECORDING_REASON_LENGTH,
      message: MAX_SHARE_MESSAGE_LENGTH,
      question: MAX_FOLLOW_UP_QUESTION_LENGTH,
      files: MAX_RESOURCE_FILES,
      bytes: MAX_RESOURCE_FILE_BYTES,
      name: MAX_RESOURCE_FILE_NAME_LENGTH,
    });
    expect(python.types).toEqual(Object.fromEntries(Object.entries(RESOURCE_FILE_TYPES)));
  });

  it.each(Object.keys(GOOD_PLANS))("both take a plan that is %s", (name) => {
    expect([name, python.plans[name], serverSays(() => recordingPlanOf(GOOD_PLANS[name], undefined))]).toEqual([
      name,
      [],
      null,
    ]);
  });

  it.each(Object.keys(GOOD_RESOURCES))("both take resources that are %s", (name) => {
    expect([name, python.resources[name], serverSays(() => resourcesOf(GOOD_RESOURCES[name], undefined))]).toEqual([
      name,
      [],
      null,
    ]);
  });

  it.each(Object.keys(WRONG_PLANS))("both refuse a plan with %s, with the same words", (name) => {
    const server = serverSays(() => recordingPlanOf(WRONG_PLANS[name], undefined));
    expect(
      server,
      `ERROR: el servidor aceptó «${name}» en para_grabar. POR QUÉ: preproduction.py lo frena y Claude no podría guardarlo. CÓMO: igualá web/src/server/storage/recording-plan.ts con recording_plan_errors de tools/preproduction.py.`,
    ).not.toBeNull();
    expect(
      python.plans[name]?.[0],
      `ERROR: preproduction.py no dice lo mismo que el servidor con «${name}». POR QUÉ: Claude ve un mensaje distinto según por dónde guarde. CÓMO: igualá recording_plan_errors (tools/preproduction.py) con storage/recording-plan.ts.`,
    ).toBe(server);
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
