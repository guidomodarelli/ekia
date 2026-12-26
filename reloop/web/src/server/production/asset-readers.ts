/** Project the minimum useful details from each native document. Private file paths, dialogue and threads stay there. */
import { SCRIPT_STATE } from "../../comun/script-review.ts";
import { pauseRows } from "../../comun/pause-review.ts";
import type { Asset, Publication, Stage } from "../../comun/production/catalog.ts";
import type { Outcome } from "../../comun/outcomes.ts";
import type { Bindings } from "../env.ts";
import { readIdeas } from "../storage/ideas.ts";
import { readResults } from "../storage/outcomes.ts";
import { getPauses } from "../storage/pauses.ts";
import { scriptSummary, type Script } from "../storage/preproduction.ts";
import type { Board } from "../storage/scale-boards.ts";
import { readSeries } from "../storage/series.ts";
import { readStory } from "../storage/stories.ts";
import { readPiece } from "../storage/studio.ts";
import { getMeta } from "../storage/video-meta.ts";
import { publicationKey } from "./publications.ts";

const studioStages = {
  revisar: "review",
  hacer_de_nuevo: "redo",
  aprobado: "approved",
  rechazado: "archived",
} satisfies Record<string, Stage>;
const videoStages = { review: "review", redo: "redo", approved: "approved", rejected: "archived" } satisfies Record<
  string,
  Stage
>;

/** The catalog lists every video: the points of the curve stay in the video's own results. */
function withoutCurve({ retentionBySecond: _points, ...values }: Outcome): Outcome {
  return values;
}

export async function ideasOf(env: Bindings): Promise<Asset[]> {
  return (await readIdeas(env))
    .filter((idea) => idea.status !== "discarded")
    .map((idea) => ({
      key: "idea:" + idea.id,
      kind: "idea",
      title: idea.title || idea.raw.slice(0, 160),
      stage: idea.status === "done" ? "archived" : "idea",
      parents: [],
      updatedAt: idea.updatedAt,
      description: idea.tags.join(" "),
    }));
}
export async function readAsset(
  env: Bindings,
  key: string,
  path: string,
  updatedAt: string,
  extras: Set<string>,
): Promise<Asset | null> {
  const [kind, id] = key.split(":") as [Asset["kind"], string];
  const base = { key, kind, updatedAt, parents: [] };
  const mark = extras.has(publicationKey(key))
    ? await (await env.VIDEOS.get(publicationKey(key)))?.json<Publication>()
    : undefined;
  const publication = mark
    ? { publication: mark, updatedAt: mark.updatedAt > updatedAt ? mark.updatedAt : updatedAt }
    : {};
  switch (kind) {
    case "video": {
      const video = await getMeta(env, id);
      if (!video || video.trashedAt) return null;
      const [pauses, [result]] = await Promise.all([
        extras.has("pauses/" + id + ".json") ? getPauses(env, id) : null,
        extras.has("outcomes/" + id + ".json") ? readResults(env, id) : [],
      ]);
      const stage = video.status ? videoStages[video.status] : "edit";
      // The network's numbers exist only once it is out there. What the person marked by hand after them wins.
      const isMeasuredLast = !!result && (!mark || result.savedAt > mark.updatedAt);
      const inferred = isMeasuredLast
        ? { publication: { published: true, revision: mark?.revision ?? 0, updatedAt: result.savedAt } }
        : {};
      const published = isMeasuredLast || !!mark?.published;
      return {
        ...base,
        ...publication,
        ...inferred,
        title: video.title,
        folder: video.folder ?? null,
        code: video.code ?? null,
        iteration: video.iter ?? null,
        stage: published ? "published" : stage,
        comments: (video.comments ?? []).filter((item) => !item.resolved).length,
        pauses: pauses ? pauseRows(pauses).waiting.length : 0,
        ...(result ? { result: { ...result, values: withoutCurve(result.values) } } : {}),
        ...(video.duration ? { seconds: video.duration } : {}),
      };
    }
    case "script": {
      const script = await (await env.VIDEOS.get(path))?.json<Script>();
      if (!script) return null;
      const summary = scriptSummary(script);
      const { titulo, idea_id, episodio_id, estado, recording, segundos } = summary;
      return {
        ...base,
        title: titulo || "Guion sin título",
        parents: idea_id ? ["idea:" + idea_id] : [],
        episodeId: episodio_id,
        stage: estado === SCRIPT_STATE.review ? "review" : estado === SCRIPT_STATE.recorded ? "edit" : "record",
        seconds: segundos,
        ...(recording
          ? {
              recording,
              takes: recording.videoIds.map((vid) => "video:" + vid),
              supports: (recording.supportVideoIds ?? []).map((vid) => "video:" + vid),
            }
          : {}),
      };
    }
    case "series": {
      const series = await readSeries(env, id);
      return series
        ? { ...base, title: series.title, episodes: series.episodes.map((episode) => episode.id), stage: "idea" }
        : null;
    }
    case "story": {
      const story = await readStory(env, id);
      if (!story || story.status === "discarded") return null;
      return {
        ...base,
        title: story.title,
        stage: story.status === "published" ? "published" : story.status === "ready" ? "approved" : "draft",
        parents: story.scriptId ? ["script:" + story.scriptId] : [],
        replies: story.feedback?.replies ?? null,
        note: story.feedback?.note?.slice(0, 300) ?? "",
      };
    }
    case "piece": {
      const piece = await readPiece(env, path);
      return piece
        ? {
            ...base,
            ...publication,
            title: piece.titulo,
            description: piece.tipo === "carrusel" ? "Carrusel" : "Historias",
            stage: mark?.published ? "published" : studioStages[piece.estado],
            iteration: piece.version,
          }
        : null;
    }
    case "scale": {
      const board = await (await env.VIDEOS.get(path))?.json<Board>();
      if (!board || board.oculto) return null;
      const script = board.pedido?.guion?.id;
      return {
        ...base,
        title: board.nombre,
        parents: script ? ["script:" + script] : [],
        stage: "draft",
        takes: (board.pedido?.crudos ?? []).map((vid) => "video:" + vid),
        videoCodes: (board.videos ?? []).flatMap((video) => (video.code ? [video.code] : [])),
      };
    }
    default:
      return null;
  }
}
