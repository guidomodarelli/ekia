/**
 * The rules of Contenido a escala (`routes/scale/scale-model.ts`): the pieces of each video, the builder's check, the
 * render queue as the kit sees it, the matching of Reloop's videos, «Renderizar todos» and the preview's stretches.
 */
import { describe, expect, it } from "vitest";
import type { Board, RenderJob, SheetSource } from "../../web/src/app/api/queries/scale.ts";
import {
  alreadyDone,
  chooseProject,
  clipsOf,
  closeLabelOf,
  cutsOf,
  formatMinutes,
  kitJob,
  listedJobs,
  matchReloopVideos,
  normalizeItem,
  piecesOf,
  projectRequestText,
  recipeText,
  renderAllPlan,
  stripBlocks,
  verify,
  whyNotRenderable,
  type DraftItem,
  type ReloopVideoRow,
  type ScaleData,
} from "../../web/src/app/routes/scale/scale-model.ts";

const SOURCE: SheetSource = {
  id: "f1",
  nombre: "Mate",
  perfume: "Mate",
  archivo: "mate · crudo cortado",
  dur: 30,
  base: "A",
  versiones: { A: { vid: "c000000001", dur: 30 } },
  partes: [
    { id: "H1", tipo: "hook", t: [0, 3], d: 3, texto: "¿Sabías que el mate…?", n: 0, play: { A: [0, 3] } },
    { id: "H2", tipo: "hook", t: [3, 6], d: 3, texto: "Tres pasos", n: 1, play: { A: [3, 6] }, promete: "pasos" },
    { id: "C1", tipo: "cuerpo", t: [6, 12], d: 6, texto: "Primero, el agua", n: 2, play: { A: [6, 12] }, paso: 1 },
    { id: "C2", tipo: "cuerpo", t: [12, 18], d: 6, texto: "Segundo, la yerba", n: 3, play: { A: [12, 18] }, paso: 2 },
    { id: "O1", tipo: "oferta", t: [18, 22], d: 4, texto: "Mi curso", n: 4, play: { A: [18, 22] } },
    { id: "CTA1", tipo: "cta", t: [22, 26], d: 4, texto: "Comentá MATE", n: 5, play: { A: [22, 26] }, organico: true },
    {
      id: "CTA2",
      tipo: "cta",
      t: [26, 30],
      d: 4,
      texto: "Hacé clic acá abajo",
      n: 6,
      play: { A: [26, 30] },
      clic: true,
    },
    { id: "H3", tipo: "hook", texto: "Gancho sin grabar", falta: true, n: 7 },
  ],
};

function board(overrides: Partial<Board> = {}): Board {
  return {
    id: "mate",
    nombre: "Mate en 30 segundos",
    carpeta: "fold0001",
    armador: true,
    grupos: [{ id: "completo", nombre: "Tu crudo cortado", largo: "La mejor toma de cada parte" }],
    fuentes: [SOURCE],
    videos: [
      { code: "mate_a", nombre: "Versión A", fuente: "f1", grupo: "completo", receta: ["H1", "C1", "C2", "CTA1"] },
      { code: "mate_b", nombre: "Versión B", fuente: "f1", grupo: "completo", receta: ["H2", "CUERPO", "CTA2"] },
      { code: "mate_c", nombre: "Versión C", fuente: "f1", grupo: "completo", receta: ["H3", "C1", "CTA1"] },
    ],
    ...overrides,
  };
}

function data(overrides: Partial<ScaleData> = {}): ScaleData {
  return { board: board(), otherBoards: {}, reloop: {}, jobs: [], ...overrides };
}

const job = (overrides: Partial<RenderJob>): RenderJob => ({
  id: "r0000000001",
  fuente: "f1",
  piezas: ["H1", "C1", "CTA1"],
  nombre: "Variante",
  estado: "pendiente",
  creado: "2026-11-29T10:00:00.000Z",
  ...overrides,
});

const ids = (...list: string[]): DraftItem[] => list.map((id) => ({ id }));

describe("scale model: pieces", () => {
  it("expands CUERPO into every body and offer piece, and GANADOR into the hook still to choose", () => {
    const pieces = piecesOf(board(), {
      code: "x",
      fuente: "f1",
      grupo: "completo",
      receta: ["GANADOR", "CUERPO", "CTA2"],
    });
    expect(pieces.map((piece) => piece.id)).toEqual(["H?", "C1", "C2", "O1", "CTA2"]);
    expect(pieces[0]?.winner).toBe(true);
  });

  it("labels a video by what its closing says", () => {
    const [cta1, cta2] = [SOURCE.partes[5], SOURCE.partes[6]];
    expect(closeLabelOf([cta1])).toBe("reel");
    expect(closeLabelOf([cta2])).toBe("anuncio");
    expect(closeLabelOf([SOURCE.partes[0]])).toBe("sin");
    expect(closeLabelOf([{ id: "Escena nueva", tipo: "nuevo", isNew: true, texto: "Seguime para más" }])).toBe("reel");
  });

  it("groups the strip: the body together, missing pieces marked", () => {
    const blocks = stripBlocks(piecesOf(board(), board().videos[2]!));
    expect(blocks.map((block) => [block.label, block.mark, block.prefix])).toEqual([
      ["H3", "falta", "Falta · "],
      ["Cuerpo", null, ""],
      ["CTA1", null, ""],
    ]);
  });

  it("keeps old drafts (a list of ids) and caps notes and new scenes", () => {
    expect(normalizeItem("H1", "mate")).toEqual({ id: "H1" });
    expect(normalizeItem({ nuevo: true, d: 14, texto: "x".repeat(500) }, "mate")).toMatchObject({ d: 10 });
    expect(normalizeItem({ id: "CTA1", de: "otro", f: "f1", nota: "ok" }, "mate")).toEqual({
      id: "CTA1",
      de: "otro",
      f: "f1",
      nota: "ok",
    });
    expect(normalizeItem({ id: "H1", de: "mate" }, "mate")).toEqual({ id: "H1" });
    expect(normalizeItem(null, "mate")).toBeNull();
  });
});

/** The check of a variant as «kind: text» lines. */
const texts = (items: DraftItem[], extra: Partial<ScaleData> = {}) =>
  verify(data(extra), SOURCE, items).map((check) => `${check.kind}: ${check.text}`);

describe("scale model: checking a variant", () => {
  it("says a hook, a body and a closing in order make sense, and counts the new cuts", () => {
    expect(texts(ids("H1", "C1", "C2", "CTA1"))).toEqual([
      "ok: Se entiende de punta a punta. Tiene 2 cortes nuevos: escuchalos en la vista previa.",
    ]);
  });

  it("warns about no hook, a hook in the middle, a repeated piece and no closing", () => {
    expect(texts(ids("O1", "H1", "O1"))).toEqual([
      "ojo: Arranca sin gancho: poné H1, H2 o H3 al principio.",
      "ojo: H1 es un gancho y quedó en el medio: los ganchos van al principio.",
      "ojo: O1 está dos veces.",
      "ojo: Termina sin cierre: sumá un CTA al final.",
    ]);
  });

  it("warns about steps out of order, a hook that promises steps, and mixing «comentá» with «hacé clic»", () => {
    expect(texts(ids("H2", "C2", "CTA1", "CTA2"))).toEqual([
      "ojo: Los pasos no cierran (Segundo): tienen que ir Primero, Segundo, Tercero… Si usás un paso suelto, sacá la línea que lo numera.",
      'ojo: H2 promete "paso a paso" y esta variante no tiene los pasos: usá otro gancho o sumá Primero, Segundo…',
      'ojo: Mezcla "comentá" con "hacé clic": elegí uno. Comentá es para orgánico; clic, para anuncios.',
    ]);
  });

  it("says when Claude builds it (a note, a new scene) and when the same combination already exists", () => {
    expect(texts([{ id: "H1", nota: "título arriba" }, { id: "CTA1" }]).at(-1)).toBe(
      "claude: Tiene 1 nota: esta variante la arma Claude, no el render automático.",
    );
    const reloop = { mate_a: { vid: "v000000001", created: "2026-11-01", status: "approved" as const, versiones: 1 } };
    const checks = verify(data({ reloop }), SOURCE, ids("H1", "C1", "C2", "CTA1"));
    expect(checks[0]).toEqual({
      kind: "dup",
      text: 'Esta combinación ya se hizo: "Versión A", ya aprobado en Reloop. Si la renderizás de nuevo sale un video igual.',
      link: "v000000001",
    });
  });

  it("does not let a missing piece or an empty new scene be rendered", () => {
    expect(whyNotRenderable(data(), SOURCE, ids("H3", "CTA1"))).toBe(
      "H3 todavía no está grabada: sacala para poder renderizar",
    );
    expect(whyNotRenderable(data(), SOURCE, [{ id: "H1" }, { nuevo: true, d: 3, texto: " " }])).toBe(
      "Escribí qué querés en la escena nueva (en la vista previa)",
    );
    expect(whyNotRenderable(data(), SOURCE, ids("H1", "CTA1"))).toBe("");
  });

  it("finds only the joins that were not together in the raw video", () => {
    expect(cutsOf(data(), SOURCE, ids("H2", "C1", "C2", "CTA2"))).toEqual([2]);
  });

  it("writes what Claude reads, with notes and new scenes", () => {
    expect(
      recipeText(data(), SOURCE, [
        { id: "H1", nota: "más rápido" },
        { nuevo: true, d: 2.5, texto: "Comentá MATE" },
      ]),
    ).toBe(
      "Variante armada en Contenido a escala (Mate en 30 segundos · Mate): H1 + NUEVA (≈ 6 s). Etiqueta: Reel.\n" +
        "Hacela a mano: tiene notas, escenas nuevas o partes de otro contenido.\n" +
        "H1: ¿Sabías que el mate…?\n   Nota: más rápido\n" +
        "ESCENA NUEVA (2,5 s · música: no · efectos de sonido: no): Comentá MATE",
    );
  });
});

describe("scale model: the queue", () => {
  it("shows a plain request as «Espera a Claude» while the automatic render is off or stuck", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    expect(kitJob(job({}), false, now)).toMatchObject({ estado: "aclaude", withoutHelper: true });
    expect(kitJob(job({}), true, now).estado).toBe("pendiente");
    const stuck = job({ estado: "renderizando", motor: "auto", tomado: "2026-11-29T11:00:00Z" });
    expect(kitJob(stuck, true, now).estado).toBe("aclaude");
    expect(kitJob({ ...stuck, motor: "Claude" }, false, now).estado).toBe("renderizando");
  });

  it("lists the variants sent, newest first, without the ones already on the board", () => {
    const jobs = [
      job({ id: "r0000000001", creado: "2026-11-29T10:00:00Z" }),
      job({ id: "r0000000002", creado: "2026-11-29T11:00:00Z" }),
      job({ id: "r0000000003", codigo: "mate_a" }),
    ];
    expect(listedJobs(data({ jobs })).map((video) => video.code)).toEqual(["job_r0000000002", "job_r0000000001"]);
  });

  it("knows a combination already on its way", () => {
    const jobs = [job({ piezas: ["H1", "C1", "CTA1"], estado: "aclaude" })];
    expect(alreadyDone(data({ jobs }), "f1", ["H1", "C1", "CTA1"])).toEqual([
      { name: "Variante", same: true, vid: null, state: null, active: true },
    ]);
    expect(alreadyDone(data({ jobs }), "f1", ["C1", "H1", "CTA1"])[0]?.same).toBe(false);
  });

  it("plans «Renderizar todos» with what stays out and why", () => {
    const reloop = { mate_a: { vid: "v000000001", created: "2026-11-01", versiones: 1 } };
    const plan = renderAllPlan(data({ reloop }), SOURCE, "todo");
    expect(plan.ready.map((video) => video.code)).toEqual(["mate_b"]);
    expect(plan.done.map((video) => video.code)).toEqual(["mate_a"]);
    expect(plan.incomplete).toEqual([{ video: board().videos[2], reason: "H3 sin grabar" }]);
    expect(plan.label).toBe("Renderizar los completos");
    expect(formatMinutes(4.4)).toBe("4 min");
    expect(formatMinutes(63)).toBe("1 h 5 min");
  });
});

describe("scale model: Reloop's videos and projects", () => {
  it("matches the project folder's videos (and subfolders) by code, the newest wins and the rest are versions", () => {
    const folders = [
      { id: "fold0001", name: "Mate" },
      { id: "sub00001", name: "Crudos", parent: "fold0001" },
      { id: "other001", name: "Otra" },
    ];
    const videos: ReloopVideoRow[] = [
      { vid: "v1", created: "2026-11-01", folder: "fold0001", code: "mate_b", title: "B" },
      { vid: "v2", created: "2026-11-03", folder: "sub00001", title: "tienda_mate_b mate_b v2" },
      { vid: "v3", created: "2026-11-05", folder: "other001", code: "mate_b" },
      { vid: "v4", created: "2026-11-02", folder: "fold0001", title: "Algo" },
      { vid: "v5", created: "2026-11-02", folder: null, title: "Variante hecha" },
    ];
    const jobs = [job({ vid: "v5", estado: "revisar" })];
    const matched = matchReloopVideos(
      board({ videos: [{ code: "mate_b", fuente: "f1", grupo: "completo", receta: [] }] }),
      videos,
      folders,
      jobs,
    );
    expect(matched["mate_b"]).toMatchObject({ vid: "v1", versiones: 1 });
    expect(matched["job_r0000000001"]).toMatchObject({ vid: "v5" });
    const byTitle = matchReloopVideos(
      board({ videos: [{ code: "tienda_mate_b", fuente: "f1", grupo: "completo", receta: [] }] }),
      videos,
      folders,
      [],
    );
    expect(byTitle["tienda_mate_b"]).toMatchObject({ vid: "v2", versiones: 1 });
  });

  it("opens the project in the address, else the last one, else the first visible", () => {
    const projects = [
      { id: "oculto", nombre: "Oculto", oculto: true },
      { id: "mate", nombre: "Mate" },
    ];
    expect(chooseProject(projects, "oculto", "mate")).toBe("oculto");
    expect(chooseProject(projects, "no-existe", "mate")).toBe("mate");
    expect(chooseProject(projects, undefined, "")).toBe("mate");
    expect(chooseProject([], undefined, "")).toBeNull();
  });

  it("writes a new project's request for Claude with its raw videos, mode and script", () => {
    const waiting = board({
      fuentes: [],
      videos: [],
      modo: "estilo",
      estilo: "reel",
      pedido: { estado: "aclaude", crudos: ["v1"], guion: { titulo: "Guion", lineas: ["Hola"], ganchos: ["Otro"] } },
    });
    expect(projectRequestText(waiting, "Mate", [{ v: "reel", n: "Reel" }], "http://reloop")).toBe(
      'Armá el proyecto de Contenido a escala "Mate en 30 segundos" (tablero mate).\n' +
        "Crudos en Reloop: http://reloop/v/v1\n" +
        'Cómo: editado con la skill reel ("Reel").\n' +
        'Guion "Guion":\nHola\nGanchos extra:\nOtro\n' +
        "Separá cada crudo en piezas (ganchos, cuerpo y cierre), subí la ficha al tablero y hacé un video por gancho con ese estilo. Los videos aparecen solos en Contenido a escala.",
    );
  });
});

describe("scale model: the preview", () => {
  it("plays consecutive pieces of the same video without a cut, and slates for what cannot be seen", () => {
    const clips = clipsOf(
      data(),
      SOURCE,
      [{ id: "C1" }, { id: "C2" }, { id: "H3" }, { nuevo: true, d: 2, texto: "x" }],
      "A",
    );
    expect(
      clips.map((clip) => [clip.slate ?? clip.vid, clip.start, clip.end, clip.parts.map((part) => part.index)]),
    ).toEqual([
      ["c000000001", 6, 18, [0, 1]],
      ["falta", 0, 3, [2]],
      ["nuevo", 0, 2, [3]],
    ]);
  });
});
