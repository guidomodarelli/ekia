// @vitest-environment node
/** Guiones: the scripts Claude writes (`preproduction.py`), what the page edits, the trash and the speaking pace. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;
const SCRIPT_ID = "20261129-120000";

const script = {
  titulo: "Un <b>guion</b>",
  ganchos: [{ dice: "Hola <em>vos</em>" }],
  partes: [
    { texto: "Primera línea", formato: "cara" },
    { texto: "Segunda", formato: "inventado" },
  ],
  cierre: "¿Y vos?",
  segundos: 30,
};

beforeAll(async () => {
  reloop = await startTestServer();
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Script = {
  id: string;
  titulo: string;
  ganchos: { dice: string }[];
  partes: { formato: string }[];
  estado: string;
  editado: number;
};

describe("scripts", () => {
  it("saves what Claude sends, cleaned, and lists it", async () => {
    const [saved, body] = await reloop.json<Script>("PUT", `/api/preproduction/scripts/${SCRIPT_ID}`, {
      json: { ...script, estado: "por grabar" },
    });
    expect(saved).toBe(200);
    expect([body.titulo, body.ganchos[0]!.dice, body.partes[1]!.formato, body.estado]).toEqual([
      "Un <em>guion</em>",
      "Hola <em>vos</em>",
      "cara",
      "por grabar",
    ]);
    const [listed, list] = await reloop.json<{ guiones: { id: string; palabras: number }[]; ritmoPorDefecto: number }>(
      "GET",
      "/api/preproduction",
    );
    expect([listed, list.ritmoPorDefecto, list.guiones.map((row) => row.id)]).toEqual([200, 2.7, [SCRIPT_ID]]);
    expect(list.guiones[0]!.palabras).toBe(7);
  });

  it("edits from the page, and answers 409 with the current script when Claude saved in between", async () => {
    const [, current] = await reloop.json<Script>("GET", `/api/preproduction/scripts/${SCRIPT_ID}`);
    const [edited, afterEdit] = await reloop.json<Script>("POST", `/api/preproduction/scripts/${SCRIPT_ID}`, {
      json: { estado: "grabado", editado_base: current.editado },
    });
    expect([edited, afterEdit.estado]).toEqual([200, "grabado"]);
    const [conflict, body] = await reloop.json<{ conflicto: boolean; guion: Script }>(
      "POST",
      `/api/preproduction/scripts/${SCRIPT_ID}`,
      {
        json: { estado: "por grabar", editado_base: current.editado - 100 },
      },
    );
    expect([conflict, body.conflicto, body.guion.estado]).toEqual([409, true, "grabado"]);
  });

  it("refuses a script without hooks and a missing one", async () => {
    expect(await reloop.json("PUT", "/api/preproduction/scripts/20261129-130000", { json: { titulo: "x" } })).toEqual([
      400,
      { error: "Al guion le faltan los ganchos o las partes" },
    ]);
    expect(await reloop.json("GET", "/api/preproduction/scripts/20261129-130000")).toEqual([
      404,
      { error: "Ese guion no existe (¿lo borraste?)" },
    ]);
    expect(await reloop.json("GET", "/api/preproduction/nada")).toEqual([404, { error: "No encontrado" }]);
  });

  it("sends to the trash and brings back", async () => {
    const [deleted, afterDelete] = await reloop.json<{ borrados: number; guiones: unknown[] }>(
      "POST",
      "/api/preproduction/delete",
      { json: { ids: [SCRIPT_ID] } },
    );
    expect([deleted, afterDelete.borrados, afterDelete.guiones]).toEqual([200, 1, []]);
    const [restored, afterRestore] = await reloop.json<{ restaurados: number }>("POST", "/api/preproduction/restore", {
      json: { ids: [SCRIPT_ID, "x"] },
    });
    expect([restored, afterRestore.restaurados]).toEqual([200, 1]);
  });

  it("needs the computer", async () => {
    expect(await online.json("GET", "/api/preproduction")).toEqual([
      404,
      { error: "Ruta desconocida: GET /api/preproduction" },
    ]);
  });
});

describe("script duration", () => {
  it("keeps the requested duration unless it is explicitly changed, including free length", async () => {
    const path = "/api/preproduction/scripts/20261221-080000";
    const save = async (method: "PUT" | "POST", seconds?: number) => {
      const body = method === "PUT" ? { ...script, segundos: seconds } : { segundos: seconds };
      const [status, saved] = await reloop.json<{ segundos: number }>(method, path, { json: body });
      return [status, saved.segundos];
    };

    expect(
      [
        await save("PUT"),
        await save("PUT", 26),
        await save("PUT"),
        await save("PUT", 0),
        await save("PUT"),
        await save("POST", 26),
        await save("POST", 0),
      ],
      "ERROR: se inventó o cambió la duración del guion. POR QUÉ: cero indica duración libre y omitir el campo conserva la elección. CÓMO: revisá newScript y editScript en storage/preproduction.ts.",
    ).toStrictEqual([
      [200, 0],
      [200, 26],
      [200, 26],
      [200, 0],
      [200, 0],
      [200, 26],
      [200, 0],
    ]);
  });
});

describe("complete scripts", () => {
  const path = "/api/preproduction/scripts/20261220-160000";
  const storageGuide =
    "POR QUÉ: una apertura, el cuerpo y el cierre pueden llevar varias frases. CÓMO: conservá todas las líneas válidas al guardar en storage/preproduction.ts.";

  it("retains every body line on creation, replacement, editing and reopening", async () => {
    const parts = Array.from({ length: 81 }, (_, index) => ({ texto: `Línea ${index + 1}.` }));
    const input = {
      ...script,
      ganchos: [{ dice: "Primero, mirá. ¿Lo ves?" }],
      variantes: ["Otra prueba. Mirá.", "Fijate acá."],
      partes: parts,
      cierre: "Ya tenés el ejemplo. Guardalo para después.",
      cierres_extra: ["Otra opción.", "Una más."],
    };
    type Result = { partes: typeof parts; cierre: string; variantes: { dice: string }[]; cierres_extra: string[] };
    const [, created] = await reloop.json<Result>("PUT", path, { json: input });
    expect(
      created.partes.map((part) => part.texto),
      `ERROR: se recortó el cuerpo al crear el guion. ${storageGuide}`,
    ).toStrictEqual(parts.map((part) => part.texto));

    const longer = [...parts, { texto: "El último paso." }];
    const [, saved] = await reloop.json<Result>("PUT", path, { json: { ...input, partes: longer } });
    expect(saved.partes.at(-1)?.texto, `ERROR: se recortó el reemplazo. ${storageGuide}`).toBe("El último paso.");
    const edited = [...parts.map((part) => part.texto), "El último paso corregido."];
    await reloop.json("POST", path, { json: { partes: edited } });
    const [, reopened] = await reloop.json<Result>("GET", path);
    expect(
      reopened.partes.map((part) => part.texto),
      `ERROR: la edición perdió parte del guion. ${storageGuide}`,
    ).toStrictEqual(edited);
    expect(
      reopened.variantes.map((hook) => hook.dice),
      `ERROR: se perdieron ganchos. ${storageGuide}`,
    ).toStrictEqual(input.variantes);
    expect([reopened.cierre, reopened.cierres_extra], `ERROR: se perdieron cierres. ${storageGuide}`).toStrictEqual([
      input.cierre,
      input.cierres_extra,
    ]);
  });

  it.each([
    ["PUT", "variantes", ["Dos.", "Tres.", "Cuatro."], 2],
    ["POST", "variantes", ["Dos.", "Tres.", "Cuatro."], 2],
    ["PUT", "cierres_extra", ["Dos.", "Tres.", "Cuatro."], 2],
    ["POST", "cierres_extra", ["Dos.", "Tres.", "Cuatro."], 2],
  ] as const)(
    "rejects %s with too many %s without touching the saved script",
    async (method, field, options, limit) => {
      const url = "/api/preproduction/scripts/20261220-160001";
      const [, original] = await reloop.json("PUT", url, { json: script });
      const optionsGuide =
        "POR QUÉ: el usuario pierde texto. CÓMO: rechazá el guardado con el campo y el máximo en storage/preproduction.ts.";

      const answer = await reloop.json(method, url, { json: { ...script, cierre: "Cambio.", [field]: options } });

      expect(answer, `ERROR: se aceptaron opciones de más. ${optionsGuide}`).toStrictEqual([
        400,
        { error: `«${field}» tiene ${options.length} opciones. Elegí hasta ${limit} y volvé a guardar.` },
      ]);
      expect(await reloop.json("GET", url), `ERROR: el rechazo modificó el guion. ${optionsGuide}`).toStrictEqual([
        200,
        original,
      ]);
    },
  );

  it("counts only filled options before checking the limit", async () => {
    const url = "/api/preproduction/scripts/20261220-160002";
    const [, result] = await reloop.json<{ variantes: { dice: string }[]; cierres_extra: string[] }>("PUT", url, {
      json: { ...script, variantes: ["Dos.", "", "Tres."], cierres_extra: ["  ", "Otro.", "Último."] },
    });
    expect(
      [result.variantes.map((hook) => hook.dice), result.cierres_extra],
      `ERROR: una opción vacía desplazó otra válida. ${storageGuide}`,
    ).toStrictEqual([
      ["Dos.", "Tres."],
      ["Otro.", "Último."],
    ]);
  });
});

describe("shots (how to record each line)", () => {
  const SHOTS_ID = "20261130-090000";
  const walkIn = { dice: "Esto <b>cambia</b>", plano: "medio", movimiento: "camina_hacia_camara" };
  const zoom = { plano: "medio", movimiento: "acercamiento", gesto: null, lugar: "" };
  const seated = { plano: "medio", angulo: "frontal", postura: "sentado", lugar: "sillón", inventado: "x" };
  const closeUp = {
    plano: "primer_plano",
    angulo: "tres_cuartos",
    movimiento: "en_mano",
    accion: "tira el expediente",
  };
  const withShots = {
    titulo: "Con tomas",
    ganchos: [{ dice: "Esto cambia todo", tomas: [walkIn, zoom] }],
    partes: [{ texto: "Primera línea", tomas: [seated] }, { texto: "Segunda línea" }],
    variantes: [{ dice: "Otro gancho", tomas: [closeUp] }],
    cierre: "¿Y vos?",
    cierre_tomas: [closeUp],
  };
  type Shot = Record<string, string>;
  type ScriptWithShots = {
    editado: number;
    ganchos: { dice: string; tomas?: Shot[] }[];
    partes: { texto: string; tomas?: Shot[] }[];
    variantes: { dice: string; tomas?: Shot[] }[];
    cierre_tomas?: Shot[];
  };

  describe("a text of the script over its limit is refused, never cut", () => {
    const LIMITED_ID = "20261221-090001";
    const base = {
      titulo: "R&D <em>claro</em>",
      ganchos: [{ dice: "Mirá esto." }],
      partes: [{ texto: "Una línea." }],
      variantes: [{ dice: "Otra apertura.", angulo: "dolor & costo" }],
    };
    const put = (fields: object) =>
      reloop.json<{ error: string }>("PUT", `/api/preproduction/scripts/${LIMITED_ID}`, {
        json: { ...base, ...fields },
      });

    it.each<[object, string]>([
      [{ titulo: `<em>${"t".repeat(80)}</em>&` }, "El título tiene 81 caracteres y se admiten hasta 80"],
      [{ idea: "i".repeat(4001) }, "La idea tiene 4001 caracteres y se admiten hasta 4000"],
      [
        { pedido: { tipo: "comenta", palabra: "P".repeat(31) } },
        "La palabra clave tiene 31 caracteres y se admiten hasta 30",
      ],
      [
        { pedido: { tipo: "comenta", que: "q".repeat(201) } },
        "Lo que reciben tiene 201 caracteres y se admiten hasta 200",
      ],
      [{ estilo: { nombre: "e".repeat(41) } }, "El nombre del estilo tiene 41 caracteres y se admiten hasta 40"],
      [
        { variantes: [{ dice: "Otra.", angulo: "a".repeat(41) }] },
        "El gancho extra 2: el ángulo tiene 41 caracteres y se admiten hasta 40",
      ],
      [
        { partes: [{ texto: "Uno." }, { texto: "Dos.", tomas: [{ lugar: "l".repeat(61) }] }] },
        "La línea 2, toma 1: el lugar tiene 61 caracteres y se admiten hasta 60",
      ],
      [
        { cierre_tomas: [{ accion: "a".repeat(201) }] },
        "El cierre, toma 1: la acción tiene 201 caracteres y se admiten hasta 200",
      ],
    ])("%#: says which, how long it is and how much goes", async (fields, message) => {
      expect(await put(fields)).toEqual([400, expect.objectContaining({ error: `${message}: acortá el texto` })]);
    });

    it("measures what the person reads: marks do not count and «&» is one character", async () => {
      const [status, saved] = await reloop.json<{ titulo: string }>("PUT", `/api/preproduction/scripts/${LIMITED_ID}`, {
        json: { ...base, titulo: `<em>${"&".repeat(40)}</em>${"t".repeat(40)}` },
      });
      expect([status, saved.titulo]).toEqual([200, `<em>${"&amp;".repeat(40)}</em>${"t".repeat(40)}`]);
    });

    it("what it gave back can be sent again as it is: nothing grows until it is refused", async () => {
      const [, saved] = await reloop.json<{ titulo: string; variantes: { angulo: string }[]; editado: number }>(
        "PUT",
        `/api/preproduction/scripts/${LIMITED_ID}`,
        { json: base },
      );
      expect(saved.variantes[0]!.angulo).toBe("dolor &amp; costo");
      const [status, again] = await reloop.json<typeof saved>("POST", `/api/preproduction/scripts/${LIMITED_ID}`, {
        json: { titulo: saved.titulo, variantes: saved.variantes, editado_base: saved.editado },
      });
      expect(
        [status, again.titulo, again.variantes[0]!.angulo],
        "ERROR: un texto que la página devuelve tal como lo recibió se escapa dos veces. POR QUÉ: crece en cada guardado hasta que se rechaza por largo. CÓMO: preClean en web/src/server/storage/preproduction.ts.",
      ).toEqual([200, saved.titulo, "dolor &amp; costo"]);
    });

    it("a style's name too", async () => {
      expect(
        await reloop.json("PUT", "/api/preproduction/styles/20261221-090002", {
          json: { nombre: "n".repeat(41), estructura: [] },
        }),
      ).toEqual([
        400,
        expect.objectContaining({
          error: "El nombre del estilo tiene 41 caracteres y se admiten hasta 40: acortá el texto",
        }),
      ]);
    });
  });

  it("keeps the full spoken text of long shots, which has no limit", async () => {
    const path = "/api/preproduction/scripts/20261221-080001";
    const spoken = "Mirá cómo encontrar el importe en la factura. ".repeat(8) + "Este es el último paso.";
    const shot = { dice: spoken, lugar: "a".repeat(60), accion: "b".repeat(200) };
    const hook = { dice: spoken, tomas: [shot] };
    const expected = { dice: spoken, lugar: "a".repeat(60), accion: "b".repeat(200) };
    await reloop.json("PUT", path, {
      json: {
        ganchos: [hook],
        variantes: [hook],
        partes: [{ texto: spoken, tomas: [shot] }],
        cierre: spoken,
        cierre_tomas: [shot],
      },
    });
    const [, saved] = await reloop.json<ScriptWithShots>("GET", path);

    expect(
      [saved.ganchos[0]?.tomas, saved.variantes[0]?.tomas, saved.partes[0]?.tomas, saved.cierre_tomas],
      "ERROR: se recortó la voz de una toma. POR QUÉ: el visor usa el texto completo para medir el plano. CÓMO: limitá solo lugar y acción en SHOT_TEXT_LIMITS.",
    ).toStrictEqual([[expected], [expected], [expected], [expected]]);
  });

  it("suggests grouping shots without splitting the spoken text", async () => {
    const tomas = Array.from({ length: 7 }, () => ({ plano: "medio" }));
    for (const [label, fields] of [
      ["El gancho", { ganchos: [{ dice: "Mirá.", tomas }] }],
      ["El cierre", { cierre_tomas: tomas }],
    ] as const) {
      const response = await reloop.json("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, {
        json: { ...withShots, ...fields },
      });

      expect(
        response,
        "ERROR: se pidió dividir el texto. POR QUÉ: el límite de seis es de tomas. CÓMO: sugerí agrupar los planos en cleanShots.",
      ).toStrictEqual([
        400,
        { error: `${label} tiene 7 tomas y van hasta 6. Agrupá los planos sin dividir el texto.` },
      ]);
    }
  });

  /** What Reloop keeps: the texts cleaned, `null` and "" left out, unknown fields dropped, nothing added. */
  const savedShots = {
    hook: [
      { dice: "Esto <em>cambia</em>", plano: "medio", movimiento: "camina_hacia_camara" },
      { plano: "medio", movimiento: "acercamiento" },
    ],
    line: [{ plano: "medio", angulo: "frontal", postura: "sentado", lugar: "sillón" }],
    other: [closeUp],
  };

  it("keeps the shots of the hook, the lines, the extra hooks and the final question, without inventing fields", async () => {
    const [status, saved] = await reloop.json<ScriptWithShots>("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, {
      json: withShots,
    });
    expect(status).toBe(200);
    expect(saved.ganchos[0]!.tomas).toEqual(savedShots.hook);
    expect(saved.partes[0]!.tomas).toEqual(savedShots.line);
    expect(saved.partes[1]!).not.toHaveProperty("tomas");
    expect(saved.variantes[0]!.tomas).toEqual(savedShots.other);
    expect(saved.cierre_tomas).toEqual(savedShots.other);
    const [, read] = await reloop.json<ScriptWithShots>("GET", `/api/preproduction/scripts/${SHOTS_ID}`);
    expect(read).toEqual(saved);
  });

  it("editing the texts from the page (as it sends them) keeps every shot", async () => {
    const [, current] = await reloop.json<ScriptWithShots>("GET", `/api/preproduction/scripts/${SHOTS_ID}`);
    const [status, edited] = await reloop.json<ScriptWithShots>("POST", `/api/preproduction/scripts/${SHOTS_ID}`, {
      json: {
        gancho: "Esto <em>cambia</em> todo",
        partes: ["Primera línea cambiada", "Segunda línea"],
        cierre: "¿Y vos qué hacés?",
        variantes: current.variantes.map((variant) => ({ ...variant, dice: `${variant.dice} cambiado` })),
        editado_base: current.editado,
      },
    });
    expect(status).toBe(200);
    expect([edited.ganchos[0]!.dice, edited.partes[0]!.texto, edited.variantes[0]!.dice]).toEqual([
      "Esto <em>cambia</em> todo",
      "Primera línea cambiada",
      "Otro gancho cambiado",
    ]);
    expect(edited.ganchos[0]!.tomas).toEqual(savedShots.hook);
    expect(edited.partes[0]!.tomas).toEqual(savedShots.line);
    expect(edited.variantes[0]!.tomas).toEqual(savedShots.other);
    expect(edited.cierre_tomas).toEqual(savedShots.other);
  });

  it("refuses a value off the list with where it is and what to write (400)", async () => {
    const wrongLine = { ...withShots, partes: [{ texto: "Una", tomas: [{ plano: "medio" }, { movimiento: "zoom" }] }] };
    expect(await reloop.json("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, { json: wrongLine })).toEqual([
      400,
      {
        error:
          "La línea 1, toma 2: «movimiento» dice «zoom», que no es un valor válido; usá uno de estos: fija, acercamiento, alejamiento, camina_hacia_camara, sigue, paneo, barrido, en_mano, orbita",
      },
    ]);
    const cases: [Record<string, unknown>, string][] = [
      [
        { ganchos: [{ dice: "Hola", tomas: [{ angulo: "de_costado" }] }] },
        "El gancho, toma 1: «angulo» dice «de_costado»",
      ],
      [
        { variantes: [{ dice: "Otro", tomas: [{ gesto: "baila" }] }] },
        "El gancho extra 2, toma 1: «gesto» dice «baila»",
      ],
      [{ cierre_tomas: [{ transicion: "fundido" }] }, "El cierre, toma 1: «transicion» dice «fundido»"],
      [{ cierre_tomas: { plano: "medio" } }, "Las tomas del cierre tienen que ser una lista"],
      [{ ganchos: [{ dice: "Hola", tomas: { plano: "medio" } }] }, "Las tomas del gancho tienen que ser una lista"],
      [{ cierre_tomas: ["medio"] }, "El cierre, toma 1: cada toma es un objeto"],
      [
        { cierre_tomas: Array.from({ length: 7 }, () => ({ plano: "medio" })) },
        "El cierre tiene 7 tomas y van hasta 6",
      ],
      [{ cierre_tomas: [{ lugar: 3 }] }, "El cierre, toma 1: «lugar» tiene que ser un texto"],
    ];
    for (const [change, message] of cases) {
      const [status, body] = await reloop.json<{ error: string }>("PUT", `/api/preproduction/scripts/${SHOTS_ID}`, {
        json: { ...withShots, ...change },
      });
      expect([status, body.error.slice(0, message.length)]).toEqual([400, message]);
    }
    const [, stillThere] = await reloop.json<ScriptWithShots>("GET", `/api/preproduction/scripts/${SHOTS_ID}`);
    expect(stillThere.partes[0]!.texto).toBe("Primera línea cambiada");
  });
});

describe("pace", () => {
  it("keeps a human pace and refuses another", async () => {
    const [saved, pace] = await reloop.json<{ valor: number }>("PUT", "/api/preproduction/pace", {
      json: { valor: 2.456, fuente: "video" },
    });
    expect([saved, pace.valor]).toEqual([200, 2.46]);
    expect(await reloop.json("PUT", "/api/preproduction/pace", { json: { valor: 9 } })).toEqual([
      400,
      { error: "Ese ritmo no parece de una persona hablando (de 1,2 a 5 palabras por segundo)" },
    ]);
    expect(await reloop.json("DELETE", "/api/preproduction/pace")).toEqual([200, { ok: true }]);
  });

  it("a body that is not JSON is a 400 with the parser's message", async () => {
    const [status, body] = await reloop.json<{ error: string }>("PUT", "/api/preproduction/pace", {
      body: "{",
      headers: { "content-type": "application/json" },
    });
    expect(status).toBe(400);
    expect(body.error.length).toBeGreaterThan(0);
  });
});

const rowOf = async (id: string) =>
  (
    await reloop.json<{ guiones: { id: string; intencion: string; forma: string; pedido: string }[] }>(
      "GET",
      "/api/preproduction",
    )
  )[1].guiones.find((row) => row.id === id);

describe("intention, format and request of a script", () => {
  const INTENT_ID = "20261207-100000";
  const withIntent = {
    ...script,
    intencion: "vender",
    forma: "objecion",
    pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" },
    cierre: "Comentá GUIA y te la mando.",
  };
  type Intent = {
    editado: number;
    intencion: string;
    forma: string;
    pedido: { tipo: string; palabra: string; que: string };
  };
  it("saves the three decisions, reads them back and lists them with their exact values", async () => {
    const [status, saved] = await reloop.json<Intent>("PUT", `/api/preproduction/scripts/${INTENT_ID}`, {
      json: withIntent,
    });
    expect(status).toBe(200);
    expect([saved.intencion, saved.forma, saved.pedido]).toEqual([
      "vender",
      "objecion",
      { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" },
    ]);
    const [, read] = await reloop.json<Intent>("GET", `/api/preproduction/scripts/${INTENT_ID}`);
    expect(read).toEqual(saved);
    expect(await rowOf(INTENT_ID)).toMatchObject({ intencion: "vender", forma: "objecion", pedido: "comenta" });
  });

  it("keeps them when Claude saves again with --id without sending them, and replaces the ones it sends", async () => {
    const [, again] = await reloop.json<Intent>("PUT", `/api/preproduction/scripts/${INTENT_ID}`, { json: script });
    expect([again.intencion, again.forma, again.pedido.tipo, again.pedido.palabra]).toEqual([
      "vender",
      "objecion",
      "comenta",
      "GUIA",
    ]);
    const [, changed] = await reloop.json<Intent>("PUT", `/api/preproduction/scripts/${INTENT_ID}`, {
      json: { ...script, intencion: "educar", pedido: { tipo: "ninguno" } },
    });
    expect([changed.intencion, changed.forma, changed.pedido]).toEqual([
      "educar",
      "objecion",
      { tipo: "ninguno", palabra: "", que: "" },
    ]);
  });

  it("allows opening and listing a script without a selected intention", async () => {
    const [, plain] = await reloop.json<Intent>("PUT", "/api/preproduction/scripts/20261207-110000", { json: script });
    expect([plain.intencion, plain.forma, plain.pedido.tipo]).toEqual(["", "", ""]);
    expect(await rowOf("20261207-110000")).toMatchObject({ intencion: "", forma: "", pedido: "" });
  });

  it("refuses a value off the list with the field and the values that go (400), saving nothing", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [
        { intencion: "alcance" },
        "«intencion» dice «alcance», que no es un valor válido; usá uno de estos: educar, inspirar, entretener, vender",
      ],
      [
        { forma: "storytelling" },
        "«forma» dice «storytelling», que no es un valor válido; usá uno de estos: pasos, lista",
      ],
      [
        { pedido: { tipo: "comentar" } },
        "«pedido.tipo» dice «comentar», que no es un valor válido; usá uno de estos: pregunta, guardar",
      ],
      [{ intencion: 3 }, "«intencion» dice «3»"],
      [{ pedido: "guardar" }, "«pedido» tiene que ser un objeto con tipo, palabra y que"],
    ];
    for (const [change, message] of cases) {
      const [status, body] = await reloop.json<{ error: string }>("PUT", `/api/preproduction/scripts/${INTENT_ID}`, {
        json: { ...script, ...change },
      });
      expect([status, body.error.slice(0, message.length)]).toEqual([400, message]);
    }
    const [, stillThere] = await reloop.json<Intent>("GET", `/api/preproduction/scripts/${INTENT_ID}`);
    expect(stillThere.intencion).toBe("educar");
  });

  it("the page corrects them (POST), keeps the rest and refuses a wrong value", async () => {
    const [, current] = await reloop.json<Intent>("GET", `/api/preproduction/scripts/${INTENT_ID}`);
    const [status, edited] = await reloop.json<Intent>("POST", `/api/preproduction/scripts/${INTENT_ID}`, {
      json: {
        intencion: "inspirar",
        forma: "historia",
        pedido: { tipo: "guardar", palabra: "", que: "" },
        editado_base: current.editado,
      },
    });
    expect([status, edited.intencion, edited.forma, edited.pedido.tipo]).toEqual([
      200,
      "inspirar",
      "historia",
      "guardar",
    ]);
    const [onlyText, kept] = await reloop.json<Intent>("POST", `/api/preproduction/scripts/${INTENT_ID}`, {
      json: { cierre: "Guardalo.", editado_base: edited.editado },
    });
    expect([onlyText, kept.intencion, kept.forma, kept.pedido.tipo]).toEqual([200, "inspirar", "historia", "guardar"]);
    const [wrong, body] = await reloop.json<{ error: string }>("POST", `/api/preproduction/scripts/${INTENT_ID}`, {
      json: { intencion: "alcance", editado_base: kept.editado },
    });
    expect([wrong, body.error.slice(0, 30)]).toEqual([400, "«intencion» dice «alcance», qu"]);
  });

  it("a style copied from a video checks its format and request too", async () => {
    const style = { nombre: "Ritmo", estructura: [{ parte: "Gancho", de: 0, a: 3, que_hace: "abre" }] };
    const [saved, body] = await reloop.json<{ forma: string; pedido: string }>(
      "PUT",
      "/api/preproduction/styles/20261207-120000",
      { json: { ...style, forma: "error", pedido: "seguime" } },
    );
    expect([saved, body.forma, body.pedido]).toEqual([200, "error", "seguime"]);
    const [wrong, wrongBody] = await reloop.json<{ error: string }>(
      "PUT",
      "/api/preproduction/styles/20261207-120000",
      {
        json: { ...style, forma: "storytelling" },
      },
    );
    expect([wrong, wrongBody.error.slice(0, 30)]).toEqual([400, "«forma» dice «storytelling», q"]);
  });
});

describe("a script made from an idea («Crear guion» on Ideas)", () => {
  let linked: TestServer;

  beforeAll(async () => {
    linked = await startTestServer();
  });
  afterAll(async () => {
    await linked.stop();
  });

  type IdeaRow = { id: string; status: string };
  const newIdea = async (status = "new") =>
    (await linked.json<IdeaRow>("POST", "/api/ideas", { json: { title: "Pedido vago vs. claro", status } }))[1];
  const ideaStatus = async (id: string) =>
    (await linked.json<{ ideas: IdeaRow[] }>("GET", "/api/ideas"))[1].ideas.find((idea) => idea.id === id)?.status;

  it("conserva la versión de la idea del pedido aunque la editen antes de guardar", async () => {
    const guide =
      "ERROR: se atribuyó otra versión de origen. POR QUÉ: una edición posterior no debe mover el vínculo. CÓMO: revisá revisionOfDraft en routes/preproduction.ts y el alta en storage/preproduction.ts.";
    const [, idea] = await linked.json<{ id: string; draft: { id: string } }>("POST", "/api/ideas", {
      json: { title: "La cita", body: "El lunes." },
    });
    const history = "/api/history/ideas/" + idea.id;
    const first = idea.draft.id;
    const [status, pinned] = await linked.json<{ number: number }>("POST", history + "?draft=" + first);
    expect([status, pinned.number], `${guide}`).toEqual([200, 1]);
    const [, changed] = await linked.json<{ draft: { id: string } }>("PATCH", "/api/ideas/" + idea.id, {
      json: { body: "El martes.", version: first },
    });
    expect((await linked.json("POST", history + "?draft=123456789abc"))[0], `${guide}`).toBe(409);
    expect((await linked.json("POST", history + "?draft=" + first))[0], `${guide}`).toBe(200);
    const save = (id: string, draft?: string) =>
      linked.json<{ idea_revision?: number }>("PUT", "/api/preproduction/scripts/" + id, {
        json: { ...script, idea_id: idea.id, idea_draft: draft, idea_revision: 99 },
      });
    const id = "20261229-123451";
    expect((await save(id, first))[1].idea_revision, `${guide}`).toBe(1);
    await linked.json("POST", history + "?draft=" + changed.draft.id);
    expect((await save(id, changed.draft.id))[1].idea_revision, `${guide}`).toBe(1);
    expect((await save(id))[1].idea_revision, `${guide}`).toBe(1);
    expect((await save("20261229-123452", "123456789abc"))[1].idea_revision, `${guide}`).toBeUndefined();
    expect((await save("20261229-123453"))[1].idea_revision, `${guide}`).toBeUndefined();
    expect((await save("20261229-123454", changed.draft.id))[1].idea_revision, `${guide}`).toBe(2);
    const [, list] = await linked.json<{ guiones: { id: string; idea_revision?: number }[] }>(
      "GET",
      "/api/preproduction",
    );
    expect(list.guiones.find((row) => row.id === id)?.idea_revision, `${guide}`).toBe(1);
  });

  it("remembers the idea it came from, lists it, and puts a new idea «doing»", async () => {
    const idea = await newIdea();
    const [saved, body] = await linked.json<Script & { idea_id: string }>(
      "PUT",
      "/api/preproduction/scripts/20261130-100000",
      { json: { ...script, idea_id: idea.id } },
    );
    expect([saved, body.idea_id]).toEqual([200, idea.id]);
    const [, list] = await linked.json<{ guiones: { id: string; idea_id: string }[] }>("GET", "/api/preproduction");
    expect(list.guiones.find((row) => row.id === "20261130-100000")?.idea_id).toBe(idea.id);
    expect(await ideaStatus(idea.id)).toBe("doing");

    // saved again with --id and without idea_id (another round of Claude): it still remembers it
    const [, again] = await linked.json<{ idea_id: string }>("PUT", "/api/preproduction/scripts/20261130-100000", {
      json: script,
    });
    expect(again.idea_id).toBe(idea.id);
  });

  it("leaves an idea that was already done as it was, and a script without an idea has none", async () => {
    const done = await newIdea("done");
    await linked.json("PUT", "/api/preproduction/scripts/20261130-110000", { json: { ...script, idea_id: done.id } });
    expect(await ideaStatus(done.id)).toBe("done");
    const [, plain] = await linked.json<{ idea_id: string }>("PUT", "/api/preproduction/scripts/20261130-120000", {
      json: script,
    });
    expect(plain.idea_id).toBe("");
  });

  it("refuses a script from an idea that is not there, saving nothing", async () => {
    expect(
      await linked.json("PUT", "/api/preproduction/scripts/20261130-130000", {
        json: { ...script, idea_id: "000000000000" },
      }),
    ).toEqual([
      404,
      {
        error:
          "La idea de la que sale el guion (idea_id 000000000000) no existe: sacá idea_id o mirá las ideas con ideas.py list.",
      },
    ]);
    expect((await linked.request("GET", "/api/preproduction/scripts/20261130-130000")).status).toBe(404);
  });
});

describe("how to say each phrase", () => {
  const NOTES_ID = "20261222-120000";
  const withNotes = {
    titulo: "Con notas",
    ganchos: [{ dice: "Mirá esto.", como_decirlo: "  Serio,   sin sonreír " }],
    partes: [{ texto: "Una línea.", como_decirlo: "Bajá la voz <b>acá</b>" }, { texto: "Otra línea." }],
    variantes: [{ dice: "Otra apertura.", como_decirlo: "Sorprendido" }],
    cierre: "¿Y vos?",
    cierre_como_decirlo: "Relajado, mirando a cámara",
  };
  type WithNotes = {
    ganchos: { como_decirlo?: string }[];
    partes: { como_decirlo?: string }[];
    variantes: { como_decirlo?: string }[];
    cierre_como_decirlo?: string;
  };
  const notesOf = (saved: WithNotes) => [
    saved.ganchos[0]?.como_decirlo,
    saved.partes.map((part) => part.como_decirlo),
    saved.variantes[0]?.como_decirlo,
    saved.cierre_como_decirlo,
  ];
  const expected = [
    "Serio, sin sonreír",
    ["Bajá la voz <em>acá</em>", undefined],
    "Sorprendido",
    "Relajado, mirando a cámara",
  ];

  it("keeps the note of each phrase, also after the page edits the text, and shows it when recording", async () => {
    const [status, saved] = await reloop.json<WithNotes>("PUT", `/api/preproduction/scripts/${NOTES_ID}`, {
      json: withNotes,
    });
    expect([status, notesOf(saved)]).toEqual([200, expected]);
    const [, edited] = await reloop.json<WithNotes>("POST", `/api/preproduction/scripts/${NOTES_ID}`, {
      json: { gancho: "Mirá esto ahora.", partes: ["Una línea corregida.", "Otra línea."], cierre: "¿A vos también?" },
    });
    expect(
      notesOf(edited),
      "ERROR: corregir el texto borró la nota de cómo decirlo. POR QUÉ: la página solo manda los textos. CÓMO: editScript no tiene que tocar como_decirlo.",
    ).toEqual(expected);
    const [, session] = await reloop.json<{ blocks: { id: string; delivery?: string }[] }>(
      "GET",
      `/api/recording/${NOTES_ID}`,
    );
    expect(session.blocks.map((block) => [block.id, block.delivery])).toEqual([
      ["hook-1", "Serio, sin sonreír"],
      ["hook-2", "Sorprendido"],
      ["body-1", "Bajá la voz <em>acá</em>"],
      ["body-2", undefined],
      ["closing", "Relajado, mirando a cámara"],
    ]);
  });

  it("refuses a note that is not a text and says where it is", async () => {
    expect(
      await reloop.json("PUT", "/api/preproduction/scripts/20261222-130000", {
        json: { ...withNotes, partes: [{ texto: "Una línea.", como_decirlo: ["serio"] }] },
      }),
    ).toEqual([400, { error: "La línea 1: «como_decirlo» tiene que ser un texto" }]);
  });
});

describe("a short text reel and the post description", () => {
  const SHORT_ID = "20261222-170000";
  const PATH = `/api/preproduction/scripts/${SHORT_ID}`;
  const short = {
    titulo: "Dos frases",
    forma: "texto_corto",
    ganchos: [{ dice: "Tu presupuesto no es caro." }],
    partes: [{ texto: "Le falta un ejemplo." }],
    descripcion: "  Primera   línea.\n\n\n\nEl desarrollo.  ",
  };
  type Saved = { descripcion?: string; partes: unknown[]; forma: string };

  it("saves one or two phrases with the development in the description, and keeps what is not sent again", async () => {
    const [status, saved] = await reloop.json<Saved>("PUT", PATH, { json: short });
    expect([status, saved.descripcion]).toEqual([200, "Primera línea.\n\nEl desarrollo."]);
    const [, onePhrase] = await reloop.json<Saved>("PUT", PATH, {
      json: { titulo: "Una", ganchos: short.ganchos, partes: [] },
    });
    expect([onePhrase.partes, onePhrase.forma, onePhrase.descripcion]).toEqual([
      [],
      "texto_corto",
      "Primera línea.\n\nEl desarrollo.",
    ]);
    const [, edited] = await reloop.json<Saved>("POST", PATH, { json: { descripcion: "Otra." } });
    expect(edited.descripcion).toBe("Otra.");
  });

  it("refuses more phrases, or more text than what is read in 15 seconds, also when the page edits it", async () => {
    await reloop.json("PUT", PATH, { json: short });
    const [tooMany, manyAnswer] = await reloop.json<{ error: string }>("PUT", PATH, {
      json: { ...short, cierre: "¿Te pasó?" },
    });
    expect([tooMany, manyAnswer.error]).toEqual([400, expect.stringContaining("3 frases en pantalla")]);
    const [tooLong, longAnswer] = await reloop.json<{ error: string }>("POST", PATH, {
      json: { gancho: "palabra ".repeat(40) },
    });
    expect([tooLong, longAnswer.error]).toEqual([400, expect.stringContaining("en leerse")]);
    const [, kept] = await reloop.json<{ ganchos: { dice: string }[] }>("GET", PATH);
    expect(kept.ganchos[0]?.dice).toBe("Tu presupuesto no es caro.");
  });

  it("still asks for the lines of a spoken script", async () => {
    const [status, answer] = await reloop.json<{ error: string }>("PUT", "/api/preproduction/scripts/20261222-170001", {
      json: { ...short, forma: "tip", partes: [] },
    });
    expect([status, answer.error]).toEqual([400, "Al guion le faltan los ganchos o las partes"]);
  });
});

const reviewError =
  "ERROR: La revisión no coincide con la frase guardada. POR QUÉ: Una sugerencia puede terminar en otro texto. CÓMO: Revisá los cambios de /api/preproduction/scripts/:id y el orden de las frases.";
const reviewScriptId = "20261226-200000";
const reviewPath = `/api/preproduction/scripts/${reviewScriptId}`;
const forReview = {
  ...script,
  estado: "en revisión",
  variantes: [{ dice: "Otra entrada" }, { dice: "Una más" }],
  cierres_extra: ["Otro cierre", "Una pregunta más"],
};
type ReviewedScript = Script & { phraseReviews?: Record<string, { vote: string }> };

describe("revisión por frase de un guion", () => {
  it("deja en revisión un alta sin estado e impide marcarla como grabada", async () => {
    const path = "/api/preproduction/scripts/20261229-153000";
    const issue =
      "ERROR: Se habilitó un guion sin revisar. POR QUÉ: Omitir el estado no autoriza grabar. CÓMO: Revisá el valor inicial de scriptState y la transición a Por grabar.";
    const [created, draft] = await reloop.json<Script>("PUT", path, { json: script });
    const [, stored] = await reloop.json<Script>("GET", path);
    const [blocked] = await reloop.json("POST", path, {
      json: { estado: "grabado", editado_base: stored.editado },
    });

    expect([created, draft.estado, stored.estado, blocked], `${issue}`).toStrictEqual([
      200,
      "en revisión",
      "en revisión",
      409,
    ]);
  });

  it.each([
    ["en revisión", "153001"],
    ["por grabar", "153002"],
    ["grabado", "153003"],
  ])("conserva %s al reemplazar sin estado", async (estado, time) => {
    const path = `/api/preproduction/scripts/20261229-${time}`;
    const [created, initial] = await reloop.json<Script>("PUT", path, { json: { ...script, estado } });
    const [saved, next] = await reloop.json<Script>("PUT", path, { json: { ...script, titulo: "Otra versión" } });

    expect(
      [created, initial.estado, saved, next.estado],
      "ERROR: Cambió el estado del guion. POR QUÉ: Un reemplazo sin estado debe conservar la decisión anterior. CÓMO: Revisá scriptState.",
    ).toStrictEqual([200, estado, 200, estado]);
  });

  it.each([{ gancho: " " }, { partes: [""] }, { partes: ["<em> </em>"] }])(
    "rechaza una frase vacía en revisión en vez de guardar la original como aprobada (%j)",
    async (change) => {
      const [, draft] = await reloop.json<ReviewedScript>("PUT", reviewPath, { json: forReview });
      const [status] = await reloop.json("POST", reviewPath, {
        json: { ...change, editado_base: draft.editado, estado: "por grabar" },
      });
      const [, stored] = await reloop.json<ReviewedScript>("GET", reviewPath);
      expect(status, `${reviewError}`).toBe(400);
      expect(stored, `${reviewError}`).toStrictEqual(draft);
    },
  );

  it("exige terminar la revisión antes de marcar el guion como grabado por la página o por el kit", async () => {
    const [, draft] = await reloop.json<ReviewedScript>("PUT", reviewPath, { json: forReview });
    const [edit] = await reloop.json("POST", reviewPath, { json: { estado: "grabado", editado_base: draft.editado } });
    const [replace] = await reloop.json("PUT", reviewPath, { json: { ...forReview, estado: "grabado" } });
    const [, stored] = await reloop.json<ReviewedScript>("GET", reviewPath);
    expect([edit, replace], `${reviewError}`).toStrictEqual([409, 409]);
    expect(stored, `${reviewError}`).toStrictEqual(draft);
  });

  it("guarda el estado en el alta, lo lista y permite pasar a grabar sin puntuar", async () => {
    const [created, draft] = await reloop.json<ReviewedScript>("PUT", reviewPath, { json: forReview });
    const [, list] = await reloop.json<{ guiones: Script[] }>("GET", "/api/preproduction");
    const [, ready] = await reloop.json<Script>("POST", reviewPath, {
      json: { estado: "por grabar", editado_base: draft.editado },
    });
    const [, reopened] = await reloop.json<Script>("POST", reviewPath, {
      json: { estado: "en revisión", editado_base: ready.editado },
    });

    expect(
      [
        created,
        draft.estado,
        list.guiones.find((row) => row.id === reviewScriptId)?.estado,
        ready.estado,
        reopened.estado,
      ],
      `${reviewError}`,
    ).toStrictEqual([200, "en revisión", "en revisión", "por grabar", "en revisión"]);
  });

  it.each(["hook-1", "hook-2", "hook-3", "body-1", "closing", "closing-2", "closing-3"])(
    "cambia y quita el pulgar de %s",
    async (id) => {
      const [, original] = await reloop.json<ReviewedScript>("PUT", reviewPath, { json: forReview });
      const patch = async (current: Script, vote: string | null) =>
        (
          await reloop.json<ReviewedScript>("POST", reviewPath, {
            json: { editado_base: current.editado, phraseReview: { id, vote } },
          })
        )[1];

      const voted = await patch(original, "up");
      const changed = await patch(voted, "down");
      const [, read] = await reloop.json<ReviewedScript>("GET", reviewPath);
      const cleared = await patch(changed, null);

      expect(
        [voted.phraseReviews, changed.phraseReviews, read.phraseReviews, cleared.phraseReviews],
        `${reviewError}`,
      ).toStrictEqual([{ [id]: { vote: "up" } }, { [id]: { vote: "down" } }, { [id]: { vote: "down" } }, undefined]);
    },
  );

  it("mantiene las marcas con las mismas palabras al moverlas, descarta el reemplazo y respeta el cierre elegido", async () => {
    const path = "/api/preproduction/scripts/20261226-200001";
    const [, original] = await reloop.json<ReviewedScript>("PUT", path, { json: forReview });
    const [, marked] = await reloop.json<ReviewedScript>("POST", path, {
      json: { editado_base: original.editado, phraseReview: { id: "body-1", vote: "up" } },
    });
    const [, noted] = await reloop.json<ReviewedScript>("POST", path, {
      json: { editado_base: marked.editado, phraseReview: { id: "closing-2", vote: "down" } },
    });
    const [, reordered] = await reloop.json<ReviewedScript>("PUT", path, {
      json: {
        ...script,
        partes: [{ texto: "Otra" }, { texto: "Primera línea" }],
        cierres_extra: forReview.cierres_extra,
        phraseReviews: { "hook-1": { vote: "down" } },
      },
    });
    const [, edited] = await reloop.json<ReviewedScript>("POST", path, {
      json: {
        editado_base: reordered.editado,
        partes: ["Otra", "Reemplazo"],
        cierre: "Otro cierre",
        cierres_extra: [script.cierre],
      },
    });

    expect(noted.phraseReviews?.["closing-2"], `${reviewError}`).toStrictEqual({ vote: "down" });
    expect(reordered.estado, `${reviewError}`).toBe("en revisión");
    expect(reordered.phraseReviews, `${reviewError}`).toStrictEqual({
      "body-2": { vote: "up" },
      "closing-2": { vote: "down" },
    });
    expect(edited.phraseReviews, `${reviewError}`).toStrictEqual({ closing: { vote: "down" } });
  });

  it.each([
    { id: "body-0", vote: "up" },
    { id: "__proto__", vote: "down" },
    { id: "hook-3", vote: "meh" },
    { id: "body-1", comment: "Va en los comentarios del documento." },
    { id: "body-1", vote: "up", comment: "Las dos cosas." },
    { id: "hook-1" },
  ])("rechaza una marca inválida %# sin tocar el documento", async (phraseReview) => {
    const [, draft] = await reloop.json<ReviewedScript>("PUT", reviewPath, { json: forReview });
    const [status] = await reloop.json("POST", reviewPath, { json: { editado_base: draft.editado, phraseReview } });
    const [, read] = await reloop.json<ReviewedScript>("GET", reviewPath);
    expect(status, `${reviewError}`).toBe(400);
    expect(read, `${reviewError}`).toStrictEqual(draft);
  });

  it("rechaza un guion distinto o una versión ausente, y los estados desconocidos", async () => {
    const [, draft] = await reloop.json<ReviewedScript>("PUT", reviewPath, { json: forReview });
    const phraseReview = { id: "body-1", vote: "down" };
    const [stale] = await reloop.json("POST", reviewPath, { json: { editado_base: draft.editado - 1, phraseReview } });
    const [missing] = await reloop.json("POST", reviewPath, { json: { phraseReview } });
    const [invalidState] = await reloop.json("POST", reviewPath, { json: { estado: "inexistente" } });
    const [wrongType] = await reloop.json("POST", reviewPath, { json: { editado_base: "ayer", phraseReview } });
    const [, read] = await reloop.json<ReviewedScript>("GET", reviewPath);
    expect([stale, missing, invalidState, wrongType], `${reviewError}`).toStrictEqual([409, 400, 400, 400]);
    expect(read, `${reviewError}`).toStrictEqual(draft);
  });
});

describe("Current script format", () => {
  const path = "/api/preproduction/scripts/20261225-225901";
  const current = {
    titulo: "Tres formas de empezar",
    intencion: "educar",
    forma: "demo",
    pedido: { tipo: "guardar" },
    ganchos: [{ dice: "Principal" }],
    variantes: [{ dice: "Alternativa A" }, { dice: "Alternativa B" }],
    partes: [{ texto: "Primera parte" }],
    cierre: "Guardalo para practicar.",
  };

  it("persists a single main hook and keeps both extra openings without a plan or candidate index", async () => {
    const [status, saved] = await reloop.json<Record<string, unknown>>("PUT", path, { json: current });
    expect(status).toBe(200);
    expect(saved).not.toHaveProperty("elegido");
    expect(saved).not.toHaveProperty("para_grabar");
    expect(saved.ganchos).toEqual([{ dice: "Principal", placa: "Principal" }]);
    expect(saved.variantes).toMatchObject(current.variantes);
  });

  it("refuses competing main hooks instead of picking one", async () => {
    const [status, body] = await reloop.json<{ error: string }>("PUT", path, {
      json: { ...current, ganchos: [{ dice: "Uno" }, { dice: "Dos" }] },
    });
    expect(status).toBe(400);
    expect(body.error).toContain("variantes");
  });
});
