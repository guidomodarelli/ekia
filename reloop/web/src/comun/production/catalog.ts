/** Read-only projections of editorial assets. They keep their native ids, tools and histories. */
import type { Revision } from "../outcomes.ts";
import type { ResourceKind } from "./workspace.ts";
export const assetLabels = {
  idea: "Idea",
  series: "Serie",
  script: "Guion",
  video: "Video",
  story: "Historia",
  piece: "Estudio",
  scale: "Variantes",
} as const;
export const stages = {
  idea: "Idea",
  record: "Para grabar",
  edit: "Para editar",
  review: "Para revisar",
  redo: "Para corregir",
  approved: "Para publicar",
  published: "Publicado",
  draft: "En preparación",
  archived: "Anterior",
} as const;
export type Stage = keyof typeof stages;
export type Publication = { published: boolean; revision: number; updatedAt: string };
export type RecordingInfo = {
  currentBlock: string | null;
  completed: number;
  total: number;
  pendingSupports: number;
  videoIds: string[];
  supportVideoIds?: string[];
  updatedAt: string;
};
export interface Asset {
  key: string;
  kind: ResourceKind;
  title: string;
  updatedAt: string;
  stage: Stage;
  parents: string[];
  takes?: string[];
  supports?: string[];
  episodes?: string[];
  episodeId?: string;
  recording?: RecordingInfo;
  seconds?: number;
  folder?: string | null;
  code?: string | null;
  iteration?: number | null;
  videoCodes?: string[];
  comments?: number;
  pauses?: number;
  result?: Revision;
  publication?: Publication;
  replies?: number | null;
  note?: string;
  description?: string;
}
export type Catalog = { assets: Asset[]; unavailable: string[] };
