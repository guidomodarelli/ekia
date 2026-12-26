import { it, expect } from "vitest";
import type { Asset } from "../../../web/src/comun/production/catalog.ts";
import type { JobSummary } from "../../../web/src/comun/production/jobs.ts";
import type { Plan } from "../../../web/src/comun/production/workspace.ts";
import { emptyBrief } from "../../../web/src/comun/production/constants/brief.ts";
import { projectsOf, priorities, findProjects } from "../../../web/src/app/routes/production/project-model.ts";
import { intentOf } from "../../../web/src/app/routes/production/intent.ts";

const membershipError =
  "ERROR: Se mezclaron proyectos que comparten una pieza. POR QUÉ: Usar el mismo archivo no permite heredar el resto de otro proyecto. CÓMO: Revisá los vínculos de projectsOf en project-model.ts.";
const versionError =
  "ERROR: La búsqueda o la próxima acción confundió versiones. POR QUÉ: Se pueden buscar todas, pero se recomienda la de mayor versión dentro de su carpeta. CÓMO: Revisá el agrupamiento y orden de project-model.ts.";
const missingError =
  "ERROR: Se ocultó una referencia faltante. POR QUÉ: La persona tiene que saber qué material falta. CÓMO: Revisá los proyectos incompletos de projectsOf en project-model.ts.";
const recordingError =
  "ERROR: La prioridad omitió una grabación o confundió un apoyo con una entrega. POR QUÉ: Una historia lista no equivale a haber grabado el guion. CÓMO: Revisá las prioridades, el tiempo disponible y los apoyos en project-model.ts.";
const intentError =
  "ERROR: La propuesta no respetó lo que se pidió o el material disponible. POR QUÉ: Claude decide el formato y la app solo fija lo que puede verificar. CÓMO: Revisá intentOf en intent.ts.";

it("distingue la revisión de un guion de la revisión de un video", () => {
  const projects = projectsOf([{ ...script, stage: "review" }], [], []);
  expect(projects[0]?.next?.label, `${recordingError}`).toBe("Revisar guion");
  expect(priorities(projects, { recordMinutes: 30 }), `${recordingError}`).toStrictEqual([]);
});

const time = "2026-12-21T08:00:00Z";
const idea: Asset = {
  key: "idea:abc",
  kind: "idea",
  title: "Una pregunta",
  parents: [],
  stage: "idea",
  updatedAt: time,
};
const script: Asset = {
  ...idea,
  key: "script:abc",
  kind: "script",
  title: "El guion",
  parents: [idea.key],
  stage: "record",
  seconds: 35,
};
const reel: Asset = {
  ...idea,
  key: "video:123",
  kind: "video",
  title: "La solución · v2",
  stage: "review",
  folder: "uno",
  comments: 2,
};
const plan: Plan = {
  ...emptyBrief,
  id: "project:1234",
  updatedAt: time,
};
const job: JobSummary = {
  id: "abcd",
  projectId: plan.id,
  kind: "edit",
  mode: "manual",
  title: "Un cierre",
  state: "waiting",
  outputs: [],
  resources: [],
  attempt: 1,
  revision: 3,
  createdAt: time,
  updatedAt: time,
};
/** A finished answer links its material without asking for anything else. */
const linking = (projectId: string, resources: string[]): JobSummary => ({
  ...job,
  id: "link-" + projectId,
  projectId,
  resources,
  kind: "suggest",
  state: "completed",
});

it("uses declared relationships without merging independent projects that share a source", () => {
  const story: Asset = { ...idea, kind: "story", key: "story:1", stage: "draft", parents: [script.key] };
  const series: Asset = { ...idea, kind: "series", key: "series:1", episodes: ["episode"] };
  const take: Asset = { ...reel, key: "video:raw", title: "Grabación", stage: "edit" };
  const projects = projectsOf(
    [idea, series, { ...script, episodeId: "episode", takes: [take.key] }, story, take, reel],
    [plan, { ...plan, id: "project:4321" }],
    [{ ...job, outputs: [reel.key] }, linking("project:4321", [reel.key])],
  );
  expect(projects.map((project) => project.id).sort(), `${membershipError}`).toStrictEqual([
    "idea:abc",
    "project:1234",
    "project:4321",
    "series:1",
  ]);
  for (const id of [idea.key, series.key]) {
    const project = projects.find((item) => item.id === id)!;
    expect(project.assets.map((item) => item.key).sort(), `${membershipError}`).toStrictEqual(
      [id, script.key, story.key, take.key].sort(),
    );
  }
  for (const project of projects.filter((item) => item.plan))
    expect(project.assets, `${membershipError}`).toStrictEqual([reel]);
  expect(priorities(projects)[0], `${membershipError}`).toMatchObject({ job: { ...job, outputs: [reel.key] } });
});

it("groups numbered versions inside their folder and recommends only the newest one", () => {
  const old = { ...reel, key: "video:old", title: "La solución · v1", comments: 5 };
  const other = { ...old, key: "video:other", folder: "otra" };
  const projects = projectsOf([reel, other, old], [], []);
  expect(projects, `${versionError}`).toHaveLength(2);
  const group = projects.find((project) => project.assets.length === 2)!;
  expect(group.title, `${versionError}`).toBe("La solución");
  expect(group.next?.asset?.key, `${versionError}`).toBe(reel.key);
  expect(findProjects(projects, "solucion v1"), `${versionError}`).toHaveLength(2);
  expect(
    priorities(projects).some((action) => action.asset?.key === old.key),
    `${versionError}`,
  ).toBe(false);
});

it("keeps missing links visible", () => {
  const projects = projectsOf([reel], [], [linking(plan.id, [reel.key, "video:gone"])]);
  expect(projects[0], `${missingError}`).toMatchObject({ missing: ["video:gone"] });
  expect(projectsOf([script], [], [])[0]?.next?.asset?.key, `${missingError}`).toBe(script.key);
});
it("prioritizes a recording in progress that fits the available time", () => {
  const short = {
    ...script,
    key: "script:2",
    recording: { completed: 1, total: 3, videoIds: [], currentBlock: "body", pendingSupports: 0, updatedAt: time },
  };
  const projects = projectsOf([script, short, { ...script, key: "script:3", seconds: 500 }], [], []);
  expect(
    priorities(projects, { recordMinutes: 10 }).map((action) => action.asset?.key),
    `${recordingError}`,
  ).toStrictEqual(["script:2", "script:abc"]);
});
it.each([
  ["Tengo diez minutos para grabar", { action: "record", minutes: 10 }],
  ["tengo 5 min para filmar", { action: "record", minutes: 5 }],
  ["¿Qué puedo grabar hoy?", { action: "record" }],
  ["qué guiones tengo para grabar", { action: "record" }],
  ["¿Qué grabo en 10 minutos?", { action: "record", minutes: 10 }],
  ["Quiero grabar", { action: "record" }],
  ["Escribime un guion para grabar mañana", { action: "create", kind: "freeform" }],
  ["Hacé una historia sobre cómo filmar", { action: "create", kind: "freeform" }],
  ["Tengo 10 minutos para grabar, escribime algo corto", { action: "create", kind: "freeform" }],
  ["mostrame lo que todavía no publiqué", { action: "unpublished" }],
  ["¿Qué recordás?", { action: "memory" }],
  ["Sacame cinco videos de esto", { action: "create", kind: "freeform" }],
  ["Hacé una historia sobre una multa", { action: "create", kind: "freeform" }],
  ["Quiero un guion, tengo 10 minutos", { action: "create", kind: "freeform" }],
  ["Guardá esta idea para más tarde", { action: "idea" }],
  ["Buscá presentación", { action: "find", query: "presentación" }],
])("understands %s", (text, expected) =>
  expect(intentOf(String(text), false), `${intentError}`).toMatchObject(expected),
);
it("leaves the format to Claude and only fixes a count of pieces to take out of a video", () => {
  expect(intentOf("mostrá lo que pasó", true), `${intentError}`).toMatchObject({ kind: "freeform" });
  expect(intentOf("hacé un carrusel", true), `${intentError}`).toMatchObject({ kind: "freeform" });
  expect(intentOf("Sacame cinco videos de esto", true), `${intentError}`).toMatchObject({ kind: "variants" });
});
it("mantiene la revisión del guion pendiente aunque ya exista una historia asociada", () => {
  const related: Asset = { ...idea, key: "story:2", kind: "story", stage: "draft", parents: [script.key] };
  const [project] = projectsOf([idea, { ...script, stage: "review" }, related], [], []);
  expect(project?.next?.label, `${recordingError}`).toBe("Revisar guion");
  expect(project?.next?.asset?.key, `${recordingError}`).toBe(script.key);
});

it("keeps a pending recording actionable even if its story already exists", () => {
  const related: Asset = { ...idea, key: "story:2", kind: "story", stage: "draft", parents: [script.key] };
  const [project] = projectsOf([idea, script, related], [], []);
  expect(project?.next?.asset?.key, `${recordingError}`).toBe(script.key);
});
it("does not lose the remaining recordings after the sixth suggestion", () => {
  const scripts = Array.from(
    { length: 8 },
    (_, index) => ({ ...script, key: "script:test" + index, seconds: index === 7 ? undefined : 35 }) as Asset,
  );
  expect(priorities(projectsOf(scripts, [], []), { recordMinutes: Infinity }), `${recordingError}`).toHaveLength(8);
});

it("keeps linked support footage separate and does not turn it into a review task", () => {
  const support = { ...reel, key: "video:props", title: "Pantalla" };
  const project = projectsOf([{ ...script, supports: [support.key] }, support], [], []);
  expect(project, `${recordingError}`).toHaveLength(1);
  expect(project[0]?.assets, `${recordingError}`).toContain(support);
  expect(project[0]?.next?.asset?.key, `${recordingError}`).toBe(script.key);
});

it("does not inherit a different project's attachments through a borrowed piece", () => {
  const owner = { ...plan, id: script.key };
  const borrower = plan;
  const projects = projectsOf(
    [script, reel],
    [owner, borrower],
    [linking(owner.id, [reel.key]), linking(borrower.id, [script.key])],
  );
  expect(projects.find((item) => item.id === borrower.id)?.assets, `${membershipError}`).toStrictEqual([script]);
  expect(projects.find((item) => item.id === owner.id)?.assets, `${membershipError}`).toContain(reel);
});

it("keeps asking for the results until the numbers Claude read are confirmed", () => {
  const published: Asset = { ...reel, stage: "published" };
  const read: JobSummary = {
    ...job,
    projectId: published.key,
    kind: "results",
    mode: "auto",
    state: "completed",
    resources: [published.key],
  };
  const guide =
    "ERROR: Hoy da por hechos resultados sin confirmar, o los pide de más. POR QUÉ: Leer la captura no guarda nada hasta que la persona confirma. CÓMO: Revisá qué pedidos descartan una pieza en nextFor (project-model.ts).";
  const pending = (asset: Asset) => priorities(projectsOf([asset], [], [read])).map((focus) => focus.asset?.key);
  expect(pending(published), `${guide}`).toStrictEqual([published.key]);
  const result = { revision: 1, savedAt: time, values: { views: 1200 } };
  expect(pending({ ...published, result }), `${guide}`).toStrictEqual([]);
});

it("keeps all questions visible even when two jobs refer to the same project", () => {
  const action = priorities(projectsOf([], [plan], [job, { ...job, id: "other" }]));
  expect(
    action.map((focus) => focus.job?.id),
    "ERROR: Se ocultó una pregunta pendiente. POR QUÉ: Un mismo proyecto puede tener dos pedidos que necesitan respuesta. CÓMO: Revisá los identificadores en priorities de project-model.ts.",
  ).toStrictEqual([job.id, "other"]);
});

it("recommends the highest version even when an old copy was changed more recently", () => {
  const first = { ...reel, key: "video:a", title: "La solución · v1", updatedAt: "2026-12-22" };
  const middle = {
    ...reel,
    key: "video:b",
    title: "Un video diferente",
    updatedAt: "2026-12-21T09:10:00Z",
    comments: 0,
  };
  const last = { ...reel, comments: 0 };
  const [project] = projectsOf([first, middle, last], [], [linking(plan.id, [first.key, middle.key, last.key])]);
  expect(project?.next?.asset?.key, `${versionError}`).not.toBe(first.key);
});

it.each(["approved", "published"] as const)("keeps recording actionable after a companion story is %s", (stage) => {
  const related: Asset = { ...idea, key: "story:2", kind: "story", stage, parents: [script.key] };
  const companion: JobSummary = {
    ...job,
    projectId: idea.key,
    state: "completed",
    kind: "stories",
    resources: [script.key],
    outputs: [related.key],
  };
  const [project] = projectsOf([idea, script, related], [], [companion]);
  expect(project?.next?.asset?.key, `${recordingError}`).toBe(script.key);
});

it("suggests a series only while an episode still needs its script", () => {
  const series: Asset = { ...idea, kind: "series", key: "series:1", episodes: ["one", "two"] };
  const first: Asset = { ...script, episodeId: "one", stage: "archived" };
  const second: Asset = { ...first, key: "script:second", episodeId: "two" };
  expect(priorities(projectsOf([series, first], [], []))[0]?.label, `${recordingError}`).toBe("Ver episodios");
  expect(priorities(projectsOf([series, first, second], [], [])), `${recordingError}`).toEqual([]);
});
