/** Build editorial projects over original links. No move, copy or rewrite of source documents. */
import type { Asset } from "../../../comun/production/catalog.ts";
import type { JobSummary } from "../../../comun/production/jobs.ts";
import type { Plan } from "../../../comun/production/workspace.ts";
import { newestVersionTitle, versionFamily, versionSuffix } from "../../lib/video-versions.ts";
import { RECORDING_GUIDE_LABEL } from "../recording/recording-links.ts";
import { searchable } from "./intent.ts";

export type Focus = { projectId: string; rank: number; label: string; reason: string; asset?: Asset; job?: JobSummary };
export type Project = {
  id: string;
  title: string;
  plan: Plan | undefined;
  assets: Asset[];
  jobs: JobSummary[];
  missing: string[];
  updatedAt: string;
  next: Focus | undefined;
};
export function familyOf(asset: Asset) {
  return asset.kind === "video" ? versionFamily(asset) : asset.key;
}
export function newestVersion(first: Asset, second: Asset) {
  const version = familyOf(first) === familyOf(second) ? newestVersionTitle(first.title, second.title) : 0;
  return version || second.updatedAt.localeCompare(first.updatedAt);
}

/** Approximate preparation plus two readings. A missing duration stays unknown. */
export function minutesFor(script: Asset) {
  return script.seconds ? Math.ceil((60 + 2 * script.seconds) / 60) : null;
}

function taskFor(asset: Asset, projectId: string): Focus | undefined {
  const task = (rank: number, label: string, reason: string): Focus => ({ asset, projectId, rank, label, reason });
  if (asset.kind === "series") return task(10, "Ver episodios", "Faltan guiones para la serie");
  if (asset.kind !== "idea" && asset.kind !== "video" && asset.kind !== "script") return;
  switch (asset.stage) {
    case "review": {
      if (asset.kind === "script") return task(5, "Revisar guion", "En revisión");
      const pending = [
        asset.comments ? asset.comments + (asset.comments === 1 ? " comentario" : " comentarios") : "",
        asset.pauses ? asset.pauses + (asset.pauses === 1 ? " pausa" : " pausas") : "",
      ]
        .filter(Boolean)
        .join(" y ");
      return task(pending ? 2 : 5, "Revisar video", pending ? pending + " para revisar" : "Esperando tu revisión");
    }
    case "redo":
      return task(3, "Ver correcciones", "Hay cambios pedidos");
    case "record": {
      const info = asset.recording;
      const time = minutesFor(asset);
      return info?.completed
        ? task(4, "Seguir con la guía", info.completed + " de " + info.total + " partes grabadas")
        : task(6, RECORDING_GUIDE_LABEL, time ? "Unos " + time + " min con ensayo" : "Guion listo para grabar");
    }
    case "edit":
      return task(7, "Preparar edición", asset.kind === "script" ? "Guion grabado" : "Material para editar");
    case "approved":
      return task(8, "Ver para publicar", "Aprobado, sin publicación registrada");
    case "published":
      return asset.kind === "video" && !asset.result
        ? task(9, "Cargar resultados", "Falta registrar los resultados")
        : undefined;
    case "idea":
      return task(10, "Crear guion", "Listo para desarrollar");
    case "draft":
      return task(11, "Continuar", "En preparación");
    default:
      return;
  }
}

export function jobFocus(job: JobSummary): Focus | undefined {
  const task = (rank: number, label: string, reason: string) => ({
    job,
    projectId: job.projectId,
    rank,
    label,
    reason,
  });
  switch (job.state) {
    case "waiting":
      return task(0, "Responder", "Falta una decisión tuya");
    case "failed":
    case "interrupted":
      return task(1, "Revisar pedido", "El pedido quedó a mitad de camino");
    case "queued":
      return task(
        job.mode === "manual" ? 1 : 12,
        job.mode === "manual" ? "Pasar pedido" : "Ver pedido",
        job.mode === "manual" ? "Esperando al asistente" : "Esperando a Claude atento",
      );
    case "running":
    case "cancelling":
      return task(12, "Ver avance", "En curso");
    default:
      return;
  }
}

/** Sort families by their most recent activity, then order just the siblings by version. */
function orderedAssets(items: Asset[]) {
  const groups = new Map<string, Asset[]>();
  items.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  for (const item of items) {
    const family = familyOf(item);
    const siblings = groups.get(family) ?? [];
    siblings.push(item);
    groups.set(family, siblings);
  }
  for (const siblings of groups.values()) siblings.sort(newestVersion);
  return Array.from(groups.values()).flat();
}
export function footage(asset: Asset) {
  return [...(asset.takes ?? []), ...(asset.supports ?? [])];
}

function nextFor(id: string, assets: Asset[], jobs: JobSummary[]) {
  const tasks = jobs.map(jobFocus).filter((task): task is Focus => !!task);
  const scripted = new Set(assets.filter((asset) => asset.kind === "script").map((asset) => asset.episodeId));
  const taken = new Set(assets.flatMap(footage));
  const parents = new Set(assets.flatMap((asset) => asset.parents));
  // Neither an idea nor a finished reading moves the piece forward: the numbers count once the person saves them.
  const requested = new Set(
    jobs
      .filter((job) => job.state !== "cancelled" && job.kind !== "suggest")
      .filter((job) => job.kind !== "results" || job.state !== "completed")
      .flatMap((job) => job.resources),
  );
  const seen = new Set<string>();
  for (const asset of assets) {
    const key = familyOf(asset);
    if (asset.kind === "series" && !asset.episodes?.some((episode) => !scripted.has(episode))) continue;
    if (
      seen.has(key) ||
      taken.has(asset.key) ||
      // A companion story or job does not finish the script's review or its recording.
      ((requested.has(asset.key) || parents.has(asset.key)) &&
        asset.stage !== "record" &&
        !(asset.kind === "script" && asset.stage === "review"))
    )
      continue;
    if (asset.title.match(versionSuffix)) seen.add(key);
    const task = taskFor(asset, id);
    if (task) tasks.push(task);
  }
  tasks.sort((first, second) => first.rank - second.rank);
  return tasks[0];
}

/**
 * Link descendants of each native or explicitly edited root independently. Multiple roots may reuse a piece.
 * @param assets - Current catalog, including the original version ids.
 * @param plans - Context that Claude understood in earlier requests.
 * @param jobs - Submitted requests including verified partial deliveries.
 * @returns One production per root, ordered by latest activity.
 */
export function projectsOf(assets: Asset[], plans: Plan[], jobs: JobSummary[]): Project[] {
  const byId = new Map(assets.map((asset) => [asset.key, asset]));
  const byPlan = new Map(plans.map((plan) => [plan.id, plan]));
  const roots = new Set([...byPlan.keys(), ...jobs.map((job) => job.projectId)]);
  const children = new Map<string, Set<string>>();
  const linked = new Set<string>();
  const families = new Map<string, Asset[]>();
  const episodes = new Map<string, string>();
  const codes = new Map<string, string[]>();
  const groupedJobs = new Map<string, JobSummary[]>();
  function link(parent: string, key: string) {
    if (parent === key) return;
    if (!children.has(parent)) children.set(parent, new Set());
    children.get(parent)!.add(key);
    linked.add(key);
  }
  for (const asset of assets) {
    for (const id of asset.episodes ?? []) episodes.set(id, asset.key);
    for (const code of asset.videoCodes ?? []) codes.set(code, [...(codes.get(code) ?? []), asset.key]);
    for (const take of footage(asset)) link(asset.key, take);
    if (asset.kind === "video") {
      const family = familyOf(asset);
      const siblings = families.get(family) ?? [];
      siblings.push(asset);
      families.set(family, siblings);
    }
  }
  for (const asset of assets) {
    for (const parent of asset.parents) if (byId.has(parent)) link(parent, asset.key);
    const series = episodes.get(asset.episodeId ?? "");
    if (series) link(series, asset.key);
    const boards = codes.get(asset.code ?? "");
    if (boards?.length === 1) link(boards[0]!, asset.key);
  }
  // Manual references belong to their project only. Reuse never imports the other owner's brief or outputs.
  const manual = new Map<string, Set<string>>();
  function attach(id: string, key: string) {
    if (id === key) return;
    if (!manual.has(id)) manual.set(id, new Set());
    manual.get(id)!.add(key);
    linked.add(key);
  }
  for (const job of jobs) {
    const group = groupedJobs.get(job.projectId) ?? [];
    group.push(job);
    groupedJobs.set(job.projectId, group);
    for (const key of [...job.resources, ...job.outputs]) attach(job.projectId, key);
  }
  const groupTitles = new Map<string, string>();
  for (const siblings of families.values()) {
    const loose = siblings.filter((entry) => !linked.has(entry.key));
    if (loose.length < 2 || !loose.some((item) => versionSuffix.test(item.title))) continue;
    loose.sort(newestVersion);
    const root = loose.find((item) => roots.has(item.key)) ?? loose.at(-1)!;
    groupTitles.set(root.key, root.title.replace(versionSuffix, "").trim());
    for (const entry of loose) if (!roots.has(entry.key)) link(root.key, entry.key);
  }
  for (const entry of assets) if (!linked.has(entry.key)) roots.add(entry.key);
  const projects: Project[] = [];
  for (const id of roots) {
    const plan = byPlan.get(id);
    const history = groupedJobs.get(id) ?? [];
    const refs = new Set([id, ...(manual.get(id) ?? [])]);
    for (const key of refs) for (const child of children.get(key) ?? []) refs.add(child);
    const items = orderedAssets(Array.from(refs).flatMap((key) => (byId.has(key) ? [byId.get(key)!] : [])));
    const missing = Array.from(refs).filter((key) => !key.startsWith("project:") && !byId.has(key));
    const title = groupTitles.get(id) || byId.get(id)?.title || history[0]?.title || "Proyecto sin título";
    const updatedAt = [
      plan?.updatedAt ?? "",
      history[0]?.updatedAt ?? "",
      ...items.map((item) => item.updatedAt),
    ].reduce((first, second) => (first > second ? first : second), "");
    projects.push({
      id,
      title,
      updatedAt,
      assets: items,
      plan,
      missing,
      jobs: history,
      next: nextFor(id, items, history),
    });
  }
  projects.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  return projects;
}
/**
 * What the person has whose name carries every word they typed, for «Pedir o buscar».
 * @param assets - Everything in Reloop.
 * @param query - What was typed; «buscá …» is left out.
 * @param limit - The most to offer.
 * @returns The matches, or none until there is enough text to tell a name.
 */
export function assetsNamed(assets: readonly Asset[], query: string, limit: number): Asset[] {
  const typed = searchable(query).replace(/^(?:busca|buscar|encontra|buscame) /, "");
  if (typed.length < 3) return [];
  const terms = typed.split(" ");
  return assets
    .filter((asset) => {
      const title = searchable(asset.title);
      return terms.every((term) => title.includes(term));
    })
    .slice(0, limit);
}
export function findProjects(projects: Project[], query: string) {
  const terms = searchable(query).split(" ");
  return projects.filter((project) => {
    const text = searchable(
      [
        project.title,
        project.plan?.goal,
        project.plan?.audience,
        ...project.assets.flatMap((item) => [item.title, item.description, item.code]),
      ].join(" "),
    );
    return terms.every((term) => text.includes(term));
  });
}
export function priorities(projects: Project[], filter: { recordMinutes?: number } = {}) {
  const actions: Focus[] = [];
  const seen = new Set<string>();
  for (const project of projects) {
    const choices =
      filter.recordMinutes !== undefined
        ? project.assets
            .filter((asset) => asset.stage === "record" && (minutesFor(asset) ?? Infinity) <= filter.recordMinutes!)
            .map((asset) => taskFor(asset, project.id))
        : [project.next, ...project.jobs.map(jobFocus)];
    for (const choice of choices) {
      if (!choice) continue;
      const key = choice.asset?.key ?? choice.job?.id ?? project.id;
      if (seen.has(key)) continue;
      actions.push(choice);
      seen.add(key);
    }
  }
  actions.sort((first, second) => first.rank - second.rank);
  return actions;
}
