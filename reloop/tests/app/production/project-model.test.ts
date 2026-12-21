import { it, expect } from "vitest";
import type { Asset } from "../../../web/src/comun/production/catalog.ts";
import type { JobSummary } from "../../../web/src/comun/production/jobs.ts";
import type { Plan } from "../../../web/src/comun/production/workspace.ts";
import { emptyBrief } from "../../../web/src/comun/production/constants/brief.ts";
import { projectsOf, priorities, findProjects } from "../../../web/src/app/routes/production/project-model.ts";
import { intentOf } from "../../../web/src/app/routes/production/intent.ts";
import { contrast, experimentRequest } from "../../../web/src/app/routes/production/experiments.ts";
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
  title: "Una prueba",
  resources: [reel.key],
  updatedAt: time,
  history: [],
  revision: 1,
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

it("uses declared relationships without merging independent projects that share a source", () => {
  const story: Asset = { ...idea, kind: "story", key: "story:1", stage: "draft", parents: [script.key] };
  const series: Asset = { ...idea, kind: "series", key: "series:1", episodes: ["episode"] };
  const take: Asset = { ...reel, key: "video:raw", title: "Grabación", stage: "edit" };
  const projects = projectsOf(
    [idea, series, { ...script, episodeId: "episode", takes: [take.key] }, story, take, reel],
    [plan, { ...plan, id: "project:4321" }],
    [{ ...job, outputs: [reel.key] }],
  );
  expect(projects.map((project) => project.id).sort()).toStrictEqual([
    "idea:abc",
    "project:1234",
    "project:4321",
    "series:1",
  ]);
  for (const id of [idea.key, series.key]) {
    const project = projects.find((item) => item.id === id)!;
    expect(project.assets.map((item) => item.key).sort()).toStrictEqual([id, script.key, story.key, take.key].sort());
  }
  for (const project of projects.filter((item) => item.plan)) expect(project.assets).toStrictEqual([reel]);
  expect(priorities(projects)[0]).toMatchObject({ job: { ...job, outputs: [reel.key] } });
});

it("groups numbered versions inside their folder and recommends only the newest one", () => {
  const old = { ...reel, key: "video:old", title: "La solución · v1", comments: 5 };
  const other = { ...old, key: "video:other", folder: "otra" };
  const projects = projectsOf([reel, other, old], [], []);
  expect(projects).toHaveLength(2);
  const group = projects.find((project) => project.assets.length === 2)!;
  expect(group.title).toBe("La solución");
  expect(group.next?.asset?.key).toBe(reel.key);
  expect(findProjects(projects, "solucion v1")).toHaveLength(2);
  expect(priorities(projects).some((action) => action.asset?.key === old.key)).toBe(false);
});

it("keeps missing links visible and does not identify a person from a folder", () => {
  const projects = projectsOf([reel], [{ ...plan, resources: [reel.key, "video:gone"] }], []);
  expect(projects[0]).toMatchObject({ missing: ["video:gone"], plan: { profile: "" } });
  expect(projectsOf([script], [], [])[0]?.next?.asset?.key).toBe(script.key);
});
it("prioritizes a recording in progress that fits the available time", () => {
  const short = {
    ...script,
    key: "script:2",
    recording: { completed: 1, total: 3, videoIds: [], currentBlock: "body", pendingSupports: 0, updatedAt: time },
  };
  const projects = projectsOf([script, short, { ...script, key: "script:3", seconds: 500 }], [], []);
  expect(priorities(projects, { recordMinutes: 10 }).map((action) => action.asset?.key)).toStrictEqual([
    "script:2",
    "script:abc",
  ]);
});
it.each([
  ["Tengo diez minutos para grabar", { action: "record", minutes: 10 }],
  ["tengo 5 min para filmar", { action: "record", minutes: 5 }],
  ["mostrame lo que todavía no publiqué", { action: "unpublished" }],
  ["¿Qué aprendimos?", { action: "learn" }],
  ["Sacame cinco videos de esto", { action: "create", kind: "variants" }],
  ["Hacé una historia sobre una multa", { action: "create", kind: "stories" }],
  ["Quiero un guion, tengo 10 minutos", { action: "create", kind: "script" }],
  ["Guardá esta idea para más tarde", { action: "idea" }],
  ["Buscá presentación", { action: "find", query: "presentación" }],
])("understands %s", (text, expected) => expect(intentOf(String(text), false)).toMatchObject(expected));
it("preserves the chosen medium and defaults to editing only with material", () => {
  expect(intentOf("mostrá lo que pasó", true)).toMatchObject({ kind: "edit" });
  expect(intentOf("hacé un carrusel", true)).toMatchObject({ kind: "carousel" });
});
it("compares the selected outcome with exact audience, campaign, dates and currency, keeping zeros", () => {
  const values = {
    campaign: "Otoño",
    audience: "Vecinos",
    from: "2026-05-01",
    to: "2026-05-07",
    costPerCustomer: 24,
    currency: "ARS",
    inquiries: 0,
  };
  const first = { ...reel, result: { values, savedAt: time, revision: 1 } };
  const second = {
    ...reel,
    key: "video:two",
    result: { ...first.result, values: { ...values, inquiries: 6, costPerCustomer: 18 } },
  };
  expect(experimentRequest(first, second, "inquiries")).toContain("Usá «" + first.title + "» como base");
  expect(contrast(first, second, "inquiries")).toMatchObject({ from: 0, to: 6, delta: 6, improved: true });
  expect(contrast(first, second, "costPerCustomer")).toMatchObject({ improved: true });
  for (const changes of [{ currency: "USD" }, { campaign: "Otra" }, { audience: "Otros" }, { to: "2026-05-08" }])
    expect(
      contrast(
        first,
        { ...second, result: { ...second.result, values: { ...second.result.values, ...changes } } },
        "costPerCustomer",
      ),
    ).toBeNull();
  expect(contrast(first, first, "inquiries")).toBeNull();
  expect(contrast(first, second, "shares")).toBeNull();
});
it("keeps a pending recording actionable even if its story already exists", () => {
  const related: Asset = { ...idea, key: "story:2", kind: "story", stage: "draft", parents: [script.key] };
  const [project] = projectsOf([idea, script, related], [], []);
  expect(project?.next?.asset?.key).toBe(script.key);
});
it("does not lose the remaining recordings after the sixth suggestion", () => {
  const scripts = Array.from(
    { length: 8 },
    (_, index) => ({ ...script, key: "script:test" + index, seconds: index === 7 ? undefined : 35 }) as Asset,
  );
  expect(priorities(projectsOf(scripts, [], []), { recordMinutes: Infinity })).toHaveLength(8);
});

it("keeps linked support footage separate and does not turn it into a review task", () => {
  const support = { ...reel, key: "video:props", title: "Pantalla" };
  const project = projectsOf([{ ...script, supports: [support.key] }, support], [], []);
  expect(project).toHaveLength(1);
  expect(project[0]?.assets).toContain(support);
  expect(project[0]?.next?.asset?.key).toBe(script.key);
});

it("does not inherit a different project's attachments through a borrowed piece", () => {
  const owner = { ...plan, id: script.key, profile: "Ana" };
  const borrower = { ...plan, resources: [script.key], profile: "Carlos" };
  const projects = projectsOf([script, reel], [owner, borrower], []);
  expect(projects.find((item) => item.id === borrower.id)?.assets).toStrictEqual([script]);
  expect(projects.find((item) => item.id === owner.id)?.assets).toContain(reel);
});

it("keeps all questions visible even when two jobs refer to the same project", () => {
  const action = priorities(projectsOf([], [plan], [job, { ...job, id: "other" }]));
  expect(action.map((focus) => focus.job?.id)).toStrictEqual([job.id, "other"]);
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
  const [project] = projectsOf([first, middle, last], [{ ...plan, resources: [first.key, middle.key, last.key] }], []);
  expect(project?.next?.asset?.key).not.toBe(first.key);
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
  expect(project?.next?.asset?.key).toBe(script.key);
});
