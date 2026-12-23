/**
 * What the Historias page works out before it shows or sends anything: which stories each filter shows, how the screens
 * reorder, a screen's text for copying and the request for Claude. The lists and limits are the server's
 * (`../../../server/storage/stories-limits.ts`).
 */
import {
  MAX_STORY_IMAGE_BYTES,
  MAX_STORY_VIDEO_BYTES,
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  STICKER_TYPES,
  STORY_KINDS,
  STORY_PURPOSE_HINTS,
  kindsOfPurpose,
  STORY_FILE_TYPES,
  STORY_PURPOSES,
  STORY_STATUSES,
  type StoryKind,
  type StoryPurpose,
} from "../../../server/storage/stories-limits.ts";
import type { StatusTone } from "../../../ui/status.tsx";
import type { Frame, Sticker, Story } from "../../api/queries/stories.ts";
import { formatFileSize } from "../preproduction/recording-model.ts";

/** The filters of the list: what the person is looking for. */
export const STORY_FILTERS = [
  { value: "pending", label: "Por publicar" },
  { value: "published", label: "Publicadas" },
  { value: "discarded", label: "Descartadas" },
  { value: "all", label: "Todas" },
] as const;
export type StoryFilter = (typeof STORY_FILTERS)[number]["value"];

/** What each filter shows: «Por publicar» is the ideas and the ones that are ready. */
const FILTER_STATUSES: Record<Exclude<StoryFilter, "all">, readonly Story["status"][]> = {
  pending: ["idea", "ready"],
  published: ["published"],
  discarded: ["discarded"],
};

/**
 * The stories a filter shows, in the order they came.
 *
 * @param stories every story.
 * @param filter the filter chosen.
 */
export const storiesWithFilter = (stories: readonly Story[], filter: StoryFilter): Story[] =>
  filter === "all" ? [...stories] : stories.filter((story) => FILTER_STATUSES[filter].includes(story.status));

/** How many stories each filter shows. */
export const countsByFilter = (stories: readonly Story[]): Record<StoryFilter, number> => ({
  pending: storiesWithFilter(stories, "pending").length,
  published: storiesWithFilter(stories, "published").length,
  discarded: storiesWithFilter(stories, "discarded").length,
  all: stories.length,
});

/**
 * Moves a screen to another place.
 *
 * @param frames the screens in order.
 * @param from the place of the one that moves.
 * @param to the place it goes to.
 * @returns the new list (the same screens when a place does not exist or does not change).
 */
export function moveFrame(frames: readonly Frame[], from: number, to: number): Frame[] {
  const exists = (place: number) => Number.isInteger(place) && place >= 0 && place < frames.length;
  if (!exists(from) || !exists(to) || from === to) return [...frames];
  const reordered = [...frames];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved!);
  return reordered;
}

/**
 * A new screen: only what is seen (a screen needs something to exist), the rest is filled in afterwards.
 *
 * @param id the screen's id (12 hexadecimal digits: Reloop keeps it, so the screen keeps its place).
 * @param visual what is seen.
 */
export const newFrame = (id: string, visual: string): Frame => ({
  id,
  visual: visual.trim(),
  text: "",
  sticker: { type: "none", prompt: "", options: [] },
  media: null,
});

/** A new screen's id. */
export const newFrameId = (): string => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** What «Copiar texto» puts on the clipboard: the screen's text as it is written. */
export const frameClipboardText = (frame: Frame): string => frame.text;

/**
 * The list with `saved` in place of the story that has its id, unless the list already has a newer version of it (an
 * answer that arrives late never goes over a newer one).
 *
 * @param list the stories the page has.
 * @param saved a story as Reloop answered it.
 * @returns the list to keep.
 */
export function mergeStories(list: readonly Story[], saved: Story): Story[] {
  return list.map((one) => (one.id === saved.id && one.updatedAt <= saved.updatedAt ? saved : one));
}

/** A group of the list: its purpose key ("" for «Sin elegir»), its name, what it is for and its stories. */
export interface StoryGroup {
  purpose: StoryPurpose | "";
  label: string;
  hint: string;
  stories: Story[];
}

const NO_GROUP_LABEL = "Sin elegir";
const NO_GROUP_HINT = "Todavía no dijiste para qué son: elegilo al abrirlas.";

/**
 * The stories of a status filter, split into the groups the page lists: De marca, Vender sin vender and De venta (always
 * there, empty or not, so each can ask Claude for ideas) and «Sin elegir» only when it has stories. The ones with
 * stories go first: an empty group never pushes a story down.
 *
 * @param stories every story.
 * @param filter the status filter.
 */
export function storiesInGroups(stories: readonly Story[], filter: StoryFilter): StoryGroup[] {
  const shown = storiesWithFilter(stories, filter);
  const groups: StoryGroup[] = (Object.keys(STORY_PURPOSES) as StoryPurpose[]).map((purpose) => ({
    purpose,
    label: STORY_PURPOSES[purpose],
    hint: STORY_PURPOSE_HINTS[purpose],
    stories: shown.filter((story) => story.purpose === purpose),
  }));
  const loose = shown.filter((story) => !Object.hasOwn(STORY_PURPOSES, story.purpose));
  if (loose.length) groups.push({ purpose: "", label: NO_GROUP_LABEL, hint: NO_GROUP_HINT, stories: loose });
  return [...groups.filter((group) => group.stories.length), ...groups.filter((group) => !group.stories.length)];
}

/** A kind as a menu offers it. */
export interface KindOption {
  value: StoryKind;
  label: string;
  hint: string;
}

/**
 * The kinds of a group for a menu: each with what it is and, when it only goes if it really happened, saying so.
 *
 * @param purpose a key of the groups, or "" (none: no kinds).
 */
export const kindsOfGroup = (purpose: string): KindOption[] =>
  kindsOfPurpose(purpose).map((value) => {
    const kind: { label: string; hint: string; onlyIfItHappened?: true } = STORY_KINDS[value];
    return {
      value,
      label: kind.label,
      hint: kind.onlyIfItHappened ? `${kind.hint} · ${ONLY_IF_IT_HAPPENED}` : kind.hint,
    };
  });

/** What a story made by hand starts with (a script's page and the Historias page both create them this way). */
export const NEW_STORY_TITLE = "Historia nueva";
export const NEW_STORY_FIRST_SCREEN = "Qué se ve en la primera pantalla";

/**
 * Selects a box's text on focus while it still has the text a new story starts with, so what is typed replaces it.
 *
 * @param box the text box that took the focus.
 * @param starter the text a new story starts with there.
 */
export function selectStarterText(box: HTMLTextAreaElement, starter: string): void {
  if (box.value === starter) box.select();
}

/** A status's color (the same chip everywhere a story's status shows). */
export const STORY_STATUS_TONES: Record<string, StatusTone> = {
  idea: "review",
  ready: "redo",
  published: "approved",
  discarded: "none",
};

/** How the page says a story's status (what it got when it is not one the page knows). */
export const storyStatusLabel = (status: string): string =>
  STORY_STATUSES[status as keyof typeof STORY_STATUSES] ?? status;

/** How the page says a story's kind ("" for none or one the page does not know). */
export const storyKindLabel = (kind: string): string =>
  Object.hasOwn(STORY_KINDS, kind) ? STORY_KINDS[kind as keyof typeof STORY_KINDS].label : "";

/** How the page says a story's group ("" for none or one the page does not know). */
export const storyPurposeLabel = (purpose: string): string =>
  Object.hasOwn(STORY_PURPOSES, purpose) ? STORY_PURPOSES[purpose as keyof typeof STORY_PURPOSES] : "";

/** What the page and the request say of the kinds that cannot be made up. */
export const ONLY_IF_IT_HAPPENED = "solo si pasó de verdad";

/**
 * The kind a story keeps when its group changes: the same one when the new group has it, none otherwise.
 *
 * @param kind the story's kind now.
 * @param purpose the group it moves to.
 */
export const kindAfterGroupChange = (kind: string, purpose: string): string =>
  kindsOfPurpose(purpose).includes(kind as StoryKind) ? kind : "";

/** The week's guide (not a rule): what kind of story goes each day. No dates, no calendar. */
export const WEEK_GUIDE = [
  { day: "Lunes", plan: "De venta" },
  { day: "Martes", plan: "Vender sin vender" },
  { day: "Miércoles", plan: "De marca" },
  { day: "Jueves", plan: "De venta" },
  { day: "Viernes", plan: "De marca o vender sin vender" },
  { day: "Sábado", plan: "Descanso" },
  { day: "Domingo", plan: "Libre" },
] as const;

/** What the person asks Claude for: what the stories are about and what they are for (both optional). */
export interface StoriesRequestInput {
  topic: string;
  /** A key of `STORY_PURPOSES`, or "" when it is open. */
  purpose: string;
  /** The script the stories go with (a script's page asks for them): Claude reads it and puts its id in each story. */
  script?: { id: string; title: string };
}

/**
 * The request for Claude: only what the person asked. What to read first, that it proposes three and waits for the answer,
 * what not to invent and how to save them, Claude already has (`TASKS["stories"]` in `tools/production_jobs.py` and
 * `stories.py --help`, with the groups, kinds, stickers and limits).
 *
 * @param input what the person wrote.
 * @returns the text.
 */
export function storiesRequest({ topic, purpose, script }: StoriesRequestInput): string {
  const subject = topic.trim();
  const group = STORY_PURPOSES[purpose as StoryPurpose];
  return [
    `Proponeme 3 secuencias distintas de historias de Instagram${subject ? ` sobre: ${subject}` : ", sobre lo que veas que falta"}.`,
    ...(Object.hasOwn(STORY_PURPOSES, purpose) ? [`Para qué son: ${group} (${purpose}).`] : []),
    ...(script
      ? [`Acompañan a mi guion «${script.title}» (id ${script.id}), para publicarlas cerca de ese video.`]
      : []),
  ].join("\n\n");
}

/**
 * A screen's sticker in one line for reading it, not editing it: its kind and what it carries (the question, the word,
 * the button's text, the answers of a poll).
 *
 * @param sticker the screen's sticker.
 * @returns the line, or "" when the screen has no sticker.
 */
export function stickerSummary(sticker: Sticker): string {
  if (sticker.type === "none") return "";
  const answers = sticker.options.filter((option) => option.trim());
  const carried = [sticker.prompt.trim(), answers.length ? `(${answers.join(" / ")})` : ""].filter(Boolean).join(" ");
  return carried ? `${STICKER_TYPES[sticker.type]}: ${carried}` : STICKER_TYPES[sticker.type];
}

/** Whether a screen has nothing at all (Reloop refuses it): no text seen, no text written, no sticker and no file. */
export const isFrameEmpty = (frame: Frame): boolean =>
  !frame.visual.trim() && !frame.text.trim() && frame.sticker.type === "none" && !frame.media;

/**
 * The sticker when its kind changes: what was written stays when the new kind uses it, a poll starts with two empty
 * options and «sin sticker» with nothing.
 *
 * @param sticker the screen's sticker now.
 * @param type the kind chosen.
 */
export function stickerWithType(sticker: Sticker, type: Sticker["type"]): Sticker {
  if (type === "none") return { type, prompt: "", options: [] };
  return {
    type,
    prompt: sticker.prompt,
    options: type === "poll" ? (sticker.options.length ? sticker.options : ["", ""]) : [],
  };
}

/** What a kind of sticker asks for in its text, as the person reads it after «Falta». */
const STICKER_ASKS = {
  poll: "la pregunta",
  question: "la pregunta",
  reply: "la palabra o la pregunta",
  link: "el texto del botón",
} as const;

/**
 * What is missing for Reloop to take the sticker, or null when it is complete. A sticker that is not complete is not
 * sent: it waits on screen until it is.
 *
 * @param sticker the sticker as the person has it.
 */
export function stickerGap(sticker: Sticker): string | null {
  if (sticker.type === "none") return null;
  if (!sticker.prompt.trim()) return `Falta ${STICKER_ASKS[sticker.type]}`;
  if (sticker.type !== "poll") return null;
  const answers = sticker.options.filter((option) => option.trim()).length;
  return answers < MIN_POLL_OPTIONS || answers > MAX_POLL_OPTIONS
    ? `Una encuesta lleva de ${MIN_POLL_OPTIONS} a ${MAX_POLL_OPTIONS} opciones`
    : null;
}

const STORY_EXTENSIONS: readonly string[] = Object.values(STORY_FILE_TYPES).flat();
const VIDEO_EXTENSIONS: readonly string[] = [...STORY_FILE_TYPES["video/mp4"], ...STORY_FILE_TYPES["video/quicktime"]];
const MEGABYTE = 1024 * 1024;

/**
 * Why a file cannot go on a screen, or null when it can: the same limits the server keeps, said before it goes up.
 *
 * @param file what the person picked.
 */
export function refusalOfStoryFile(file: File): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!file.name.includes(".") || !STORY_EXTENSIONS.includes(extension))
    return `«${file.name}» no se puede subir: tiene que ser una foto (PNG, JPG o WEBP) o un video (MP4 o MOV)`;
  const limit = VIDEO_EXTENSIONS.includes(extension) ? MAX_STORY_VIDEO_BYTES : MAX_STORY_IMAGE_BYTES;
  if (file.size > limit)
    return `«${file.name}» pesa ${formatFileSize(file.size)} y se admiten hasta ${MAX_STORY_IMAGE_BYTES / MEGABYTE} MB las fotos y ${MAX_STORY_VIDEO_BYTES / MEGABYTE} MB los videos`;
  return null;
}

/** What the file picker offers: the photos and videos the server keeps. */
export const ACCEPTED_STORY_FILES =
  "image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.png,.jpg,.jpeg,.webp,.mp4,.mov";
