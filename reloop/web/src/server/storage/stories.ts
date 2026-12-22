/**
 * Historias: short sequences of screens for Instagram stories (the 24-hour ones). Reloop does not publish to Instagram:
 * the person copies the text, saves or shares the file and publishes by hand; she decides whether to publish it, change
 * it or make her own. Each story is its own document of the bucket ({@link STORIES_PREFIX}); deleted ones wait
 * {@link STORIES_TRASH_DAYS} days in {@link STORIES_TRASH_PREFIX}. Plain text (the page shows it as text), instants in
 * ISO UTC with `Z`.
 *
 * The link between a story and its script is kept only here (`scriptId`): the script keeps nothing, it shows the
 * stories that point to it.
 *
 * Two writers meet here, the page (`PATCH`, always with the `updatedAt` it had) and Claude (`POST` and `PUT` with
 * `tools/stories.py`, optionally with it); see `versioned-documents.ts` for how a crossed save is refused. What the
 * person learned (`feedback`) is hers: a save by Claude never takes it nor overwrites it.
 */
import type { Bindings } from "../env.ts";
import { fail, isPlainObject } from "../http.ts";
import { listValue, nextUpdatedAt, oneLine, paragraphs, shown } from "./document-text.ts";
import { PRE_SCRIPTS, isScriptId } from "./preproduction.ts";
import {
  MAX_FEEDBACK_NOTE_LENGTH,
  MAX_FEEDBACK_REPLIES,
  MAX_FRAME_TEXT_LENGTH,
  MAX_FRAME_VISUAL_LENGTH,
  MAX_POLL_OPTIONS,
  MAX_STICKER_OPTION_LENGTH,
  MAX_STICKER_PROMPT_LENGTH,
  MAX_STORY_FRAMES,
  MAX_STORY_TITLE_LENGTH,
  MAX_STORY_WHY_LENGTH,
  MIN_POLL_OPTIONS,
  STICKER_TYPES,
  STORY_KINDS,
  STORY_PURPOSES,
  STORY_STATUSES,
  kindsOfPurpose,
  type StoryFileType,
} from "./stories-limits.ts";
import { cleanStoryFileName, deleteStoryFiles, isStoryFileId, type StoryMedia } from "./story-files.ts";
import { assertCurrentVersion, createDocumentStore } from "./versioned-documents.ts";

export const STORIES_PREFIX = "stories/items/";
export const STORIES_TRASH_PREFIX = "stories/trash/";
/** Deleted stories wait this long in the trash. */
export const STORIES_TRASH_DAYS = 7;
const STORY_ID = /^[a-f0-9]{12}$/;

export const MISSING_STORY = "Esa historia no existe (¿la borraste?)";
const NOT_IN_TRASH = "Esa historia no está en la papelera";
const NOT_AN_OBJECT =
  'Mandá la historia como un objeto JSON: {"title": "…", "frames": [{"visual": "…", "text": "…"}]}.';
const CHANGED_MEANWHILE = "La historia cambió mientras la editabas (la guardó Claude u otra pestaña)";
const VERSION_WORDS = {
  ofTheDocument: "de la historia",
  changedMeanwhile: CHANGED_MEANWHILE,
  conflictKey: "story",
} as const;

/** The sticker of a screen: what Instagram's own stickers ask the person to type. */
export interface Sticker {
  /** A key of `STICKER_TYPES`. */
  type: keyof typeof STICKER_TYPES;
  /** The question of a poll or a box of questions, the word or question of «reply», the text of the link's button. */
  prompt: string;
  /** Only a poll has them (2 to 4). */
  options: string[];
}

/** One screen: what is seen, the text written on it, its sticker and its photo or video. */
export interface Frame {
  id: string;
  visual: string;
  text: string;
  sticker: Sticker;
  media: StoryMedia | null;
}

/** What the person learned (hers, never Claude's). */
export interface Feedback {
  /** How many people answered, or null when she did not say. */
  replies: number | null;
  note: string;
}

/** A story, as it is saved and as the API answers it. */
export interface Story {
  id: string;
  title: string;
  /** The group: a key of `STORY_PURPOSES`, or "". */
  purpose: string;
  /** The kind, of the group's own (`STORY_KINDS`), or "" (no group, or none chosen). */
  kind: string;
  /** A key of `STORY_STATUSES`. */
  status: keyof typeof STORY_STATUSES;
  why: string;
  /** The script that goes with it, or "" (loose). */
  scriptId: string;
  frames: Frame[];
  feedback: Feedback;
  createdAt: string;
  updatedAt: string;
  /** When it became published ("" while it is not). */
  publishedAt: string;
  /** Only in the trash: when it was deleted. */
  deletedAt?: string;
}

/** A screen as a body brings it: what is absent is cleaned up (the id and the file's details are Reloop's). */
export interface FrameInput {
  id?: string;
  visual?: string;
  text?: string;
  sticker?: Partial<Sticker> | null;
  /** The uploaded file (`id`), `null` for none; absent keeps the screen's file when it has the same id. */
  media?: Partial<StoryMedia> | null;
}

/** What the page sends to `PATCH /api/stories/:id`: what changed (the screens whole) and the version it had. */
export interface StoryChanges {
  title?: string;
  purpose?: string;
  kind?: string;
  status?: string;
  why?: string;
  scriptId?: string;
  frames?: FrameInput[];
  feedback?: Partial<Feedback>;
  baseUpdatedAt: string;
}

/** What Claude sends to `POST /api/stories` and `PUT /api/stories/:id`: the whole story (the feedback is not taken). */
export interface StoryDraft {
  title: string;
  purpose?: string;
  kind?: string;
  status?: string;
  why?: string;
  scriptId?: string;
  frames: FrameInput[];
  /** The `updatedAt` of the story Claude read: if it changed since, the save is refused with 409. */
  baseUpdatedAt?: string;
}

/** True for a story or screen id. */
export const isStoryId = (id: string) => STORY_ID.test(id);
/** A new story or screen id. */
export const newStoryId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** The files of a story that are uploaded, by id: what a body may name in `media`. */
export type UploadedFiles = ReadonlyMap<string, StoryMedia>;

const NO_FEEDBACK = (): Feedback => ({ replies: null, note: "" });

/**
 * The ids of the files a body names in its screens' `media` (the ones that look like ids: a wrong one is refused when
 * the body is checked). The route looks them up in the bucket before checking.
 *
 * @param body the parsed body.
 */
export function mediaIdsIn(body: unknown): string[] {
  if (!isPlainObject(body) || !Array.isArray(body.frames)) return [];
  return body.frames.flatMap((entry: unknown) =>
    isPlainObject(entry) && isPlainObject(entry.media) && typeof entry.media.id === "string" ? [entry.media.id] : [],
  );
}

/** For the shared cleaners, which cut at a limit: a story's text is never cut, {@link withinLimit} refuses it. */
const UNCUT = Number.POSITIVE_INFINITY;

/**
 * A clean text that fits. Its length is JavaScript's own (UTF-16 units, an emoji is two or more), the same that
 * `tools/stories.py` counts. The page's boxes have no limit of their own: they show this refusal and keep the text.
 *
 * @param clean the text, already cleaned.
 * @param max how much goes.
 * @param field how the error names it, with its screen («La pantalla 2: el texto»).
 * @throws a 400 that says the field, how long it is and how much goes.
 */
function withinLimit(clean: string, max: number, field: string): string {
  if (clean.length > max)
    fail(400, `${field} tiene ${clean.length} caracteres y se admiten hasta ${max}: acortá el texto`);
  return clean;
}

/** What a text field of a screen is: text, or nothing (absent and `null`). @throws a 400 for anything else. */
function frameText(sent: unknown, where: string, field: string, clean: (text: string) => string): string {
  if (sent === undefined || sent === null) return "";
  if (typeof sent !== "string") fail(400, `${where}: «${field}» tiene que ser un texto`);
  return clean(sent);
}

/** The sticker of a screen. @throws a 400 that says the screen and what is wrong. */
function cleanSticker(sent: unknown, where: string): Sticker {
  if (sent === undefined || sent === null) return { type: "none", prompt: "", options: [] };
  if (!isPlainObject(sent)) fail(400, `${where}: «sticker» tiene que ser un objeto con «type»`);
  const type = (listValue(sent.type, where, "sticker.type", STICKER_TYPES) || "none") as Sticker["type"];
  const prompt = frameText(sent.prompt, where, "sticker.prompt", (text) =>
    withinLimit(oneLine(text, UNCUT), MAX_STICKER_PROMPT_LENGTH, `${where}: el texto del sticker`),
  );
  const sentOptions = sent.options ?? [];
  if (!Array.isArray(sentOptions) || sentOptions.some((option) => typeof option !== "string"))
    fail(400, `${where}: «sticker.options» tiene que ser una lista de textos`);
  const options = (sentOptions as string[])
    .map((option, index) =>
      withinLimit(oneLine(option, UNCUT), MAX_STICKER_OPTION_LENGTH, `${where}: la opción ${index + 1} del sticker`),
    )
    .filter((option) => option);
  if (type === "none") {
    if (prompt) fail(400, `${where}: el sticker «none» no lleva «prompt»`);
  } else if (!prompt) fail(400, `${where}: el sticker «${type}» necesita «prompt»`);
  if (type !== "poll" && options.length) fail(400, `${where}: solo el sticker «poll» lleva opciones`);
  if (type === "poll" && (options.length < MIN_POLL_OPTIONS || options.length > MAX_POLL_OPTIONS))
    fail(
      400,
      `${where}: el sticker «poll» lleva de ${MIN_POLL_OPTIONS} a ${MAX_POLL_OPTIONS} opciones y tiene ${options.length}`,
    );
  return { type, prompt, options };
}

/**
 * The file a screen shows, checked against what is uploaded in this story.
 *
 * @param sent the `media` of the screen.
 * @param where what the error starts with.
 * @param storyId the story the file has to be uploaded in.
 * @param uploaded the files of the story that are uploaded.
 * @param previous the screen's file before this save (kept when the body does not say).
 * @throws a 400 for a shape that is not one, an id that is not one or a file that is not uploaded.
 */
function cleanMedia(
  sent: unknown,
  where: string,
  storyId: string,
  uploaded: UploadedFiles,
  previous: StoryMedia | null,
): StoryMedia | null {
  if (sent === undefined) return previous;
  if (sent === null) return null;
  if (!isPlainObject(sent))
    fail(400, `${where}: «media» tiene que ser un objeto con el «id» del archivo subido, o null`);
  if (typeof sent.id !== "string" || !isStoryFileId(sent.id))
    fail(
      400,
      `${where}: «media.id» dice «${shown(sent.id ?? null)}», que no es un id de archivo (usá el id que devuelve la subida: 32 letras y números)`,
    );
  const file = uploaded.get(sent.id);
  if (!file)
    fail(
      400,
      `${where}: el archivo ${sent.id} no está subido en esta historia: subilo primero (POST /api/stories/${storyId}/files) y nombralo después`,
    );
  const sentName = typeof sent.name === "string" && sent.name.trim() ? sent.name : "";
  const name = cleanStoryFileName(
    sentName || (previous?.id === sent.id ? previous.name : "") || file.name,
    file.type as StoryFileType,
  );
  return { id: sent.id, name, type: file.type, bytes: file.bytes };
}

/** What the screens of a body are checked against. */
interface FrameContext {
  storyId: string;
  /** Whether a screen keeps the id it brings (replacing or editing a story); a new story gives every screen its own. */
  keepIds: boolean;
  /** The story's screens before this save, by id (a screen that comes without `media` keeps its file). */
  previous: ReadonlyMap<string, Frame>;
  uploaded: UploadedFiles;
}

/**
 * The screens that came, checked: each one keeps its id when it brought a valid one (and gets a new one otherwise).
 *
 * @param sent the `frames` of the body.
 * @param context what they are checked against.
 * @throws a 400 that says which screen and what is wrong.
 */
function cleanFrames(sent: unknown, context: FrameContext): Frame[] {
  if (!Array.isArray(sent)) fail(400, "«frames» tiene que ser una lista de pantallas");
  if (!sent.length) fail(400, "La historia necesita al menos una pantalla");
  if (sent.length > MAX_STORY_FRAMES)
    fail(
      400,
      `La historia tiene ${sent.length} pantallas: se admiten hasta ${MAX_STORY_FRAMES} pantallas, partila en dos historias`,
    );
  const seenAt = new Map<string, number>();
  return sent.map((entry: unknown, index) => {
    const position = index + 1;
    const where = `La pantalla ${position}`;
    if (!isPlainObject(entry))
      fail(400, `${where} tiene que ser un objeto con «visual», «text» o «sticker» (y, si querés, «media»)`);
    let id = newStoryId();
    if (context.keepIds && entry.id !== undefined && entry.id !== null && entry.id !== "") {
      if (typeof entry.id !== "string" || !isStoryId(entry.id))
        fail(
          400,
          `${where}: «id» dice «${shown(entry.id)}», que no es un id de pantalla (usá el que devuelve «stories.py show --json» o no lo mandes)`,
        );
      const first = seenAt.get(entry.id);
      if (first !== undefined) fail(400, `Las pantallas ${first} y ${position} tienen el mismo id`);
      seenAt.set(entry.id, position);
      id = entry.id;
    }
    const visual = frameText(entry.visual, where, "visual", (typed) =>
      withinLimit(oneLine(typed, UNCUT), MAX_FRAME_VISUAL_LENGTH, `${where}: lo que se ve`),
    );
    const text = frameText(entry.text, where, "text", (typed) =>
      withinLimit(paragraphs(typed, UNCUT, "text"), MAX_FRAME_TEXT_LENGTH, `${where}: el texto`),
    );
    const sticker = cleanSticker(entry.sticker, where);
    const media = cleanMedia(
      entry.media,
      where,
      context.storyId,
      context.uploaded,
      context.previous.get(id)?.media ?? null,
    );
    if (!visual && !text && sticker.type === "none" && !media)
      fail(400, `${where} está vacía: necesita qué se ve, un texto, un sticker o un archivo`);
    return { id, visual, text, sticker, media };
  });
}

/** The title: required, one line. @throws a 400 when it is empty or too long. */
function cleanTitle(sent: unknown): string {
  const title = withinLimit(oneLine(sent, UNCUT), MAX_STORY_TITLE_LENGTH, "El título");
  if (!title) fail(400, "«title» es obligatorio (el nombre de la historia, en pocas palabras)");
  return title;
}

/** Why it may work: optional, with its lines. @throws a 400 when it is not text or is too long. */
const cleanWhy = (sent: unknown): string =>
  withinLimit(paragraphs(sent, UNCUT, "why"), MAX_STORY_WHY_LENGTH, "El porqué");

/** The group: absent is none. @throws a 400 for a value that is not on the list. */
const cleanPurpose = (sent: unknown): string => listValue(sent, "", "purpose", STORY_PURPOSES);

/**
 * The kind, which has to be one of its group's (a kind without a group, or of another one, is refused).
 *
 * @param sent what came as `kind`.
 * @param purpose the group already cleaned.
 * @throws a 400 that says which kinds go.
 */
function cleanKind(sent: unknown, purpose: string): string {
  if (sent === undefined || sent === null || sent === "") return "";
  if (!purpose)
    fail(
      400,
      `«kind» dice «${shown(sent)}», pero la historia no tiene «purpose»: el tipo es de un grupo, elegí primero uno (${Object.keys(STORY_PURPOSES).join(", ")})`,
    );
  const ofTheGroup = Object.fromEntries(kindsOfPurpose(purpose).map((kind) => [kind, STORY_KINDS[kind].label]));
  return listValue(sent, "", "kind", ofTheGroup);
}

/** The status: absent is an idea. @throws a 400 for a value that is not on the list. */
const cleanStatus = (sent: unknown): Story["status"] =>
  (listValue(sent, "", "status", STORY_STATUSES) || "idea") as Story["status"];

/** The script's id: absent, `null` and "" are none. @throws a 400 for a value that is not the id of a script. */
function cleanScriptId(sent: unknown): string {
  if (sent === undefined || sent === null || sent === "") return "";
  if (typeof sent !== "string" || !isScriptId(sent))
    fail(
      400,
      `«scriptId» dice «${shown(sent)}», que no es un id de guion (usá el de un guion de Reloop, como 20261208-120000, o dejalo vacío)`,
    );
  return sent;
}

/**
 * The feedback with what the page changed in it: each part on its own (absent keeps it).
 *
 * @throws a 400 for a number that is not a count of people, or a note that is not text or is too long.
 */
function editedFeedback(sent: unknown, kept: Feedback): Feedback {
  if (!isPlainObject(sent)) fail(400, "«feedback» tiene que ser un objeto con «replies» y «note»");
  let replies = kept.replies;
  if (sent.replies !== undefined) {
    if (
      sent.replies !== null &&
      (!Number.isInteger(sent.replies) ||
        (sent.replies as number) < 0 ||
        (sent.replies as number) > MAX_FEEDBACK_REPLIES)
    )
      fail(400, "«feedback.replies» tiene que ser un número entero de 0 en adelante, o null");
    replies = sent.replies as number | null;
  }
  const note =
    sent.note === undefined
      ? kept.note
      : withinLimit(paragraphs(sent.note, UNCUT, "feedback.note"), MAX_FEEDBACK_NOTE_LENGTH, "La nota");
  return { replies, note };
}

/** The body as an object. @throws a 400 when it is not one. */
function bodyObject(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) fail(400, NOT_AN_OBJECT);
  return body;
}

/** When a story became published: the moment it did, kept while it stays so ("" while it is not). */
const publishedAtOf = (status: Story["status"], previous: Story | null, now: string): string =>
  status !== "published" ? "" : previous?.status === "published" && previous.publishedAt ? previous.publishedAt : now;

const framesByIdOf = (story: Story | null): ReadonlyMap<string, Frame> =>
  new Map((story?.frames ?? []).map((frame) => [frame.id, frame]));

/**
 * A new story from what Claude sent (its feedback is empty: it is the person's).
 *
 * @param body the parsed body.
 * @param id its new id.
 * @param now the current instant (ISO UTC).
 * @param uploaded the files uploaded in this story (none, for a new one: it names none).
 * @throws a 400 that says what is wrong.
 */
export function newStory(body: unknown, id: string, now: string, uploaded: UploadedFiles = new Map()): Story {
  const sent = bodyObject(body);
  const status = cleanStatus(sent.status);
  const purpose = cleanPurpose(sent.purpose);
  return {
    id,
    title: cleanTitle(sent.title),
    purpose,
    kind: cleanKind(sent.kind, purpose),
    status,
    why: cleanWhy(sent.why),
    scriptId: cleanScriptId(sent.scriptId),
    frames: cleanFrames(sent.frames, { storyId: id, keepIds: false, previous: new Map(), uploaded }),
    feedback: NO_FEEDBACK(),
    createdAt: now,
    updatedAt: now,
    publishedAt: publishedAtOf(status, null, now),
  };
}

/**
 * The status a replacement leaves: Claude only moves a story between idea and ready. Publishing and discarding are the
 * person's, so a published or discarded story keeps its status (and its publishedAt), and a replacement never
 * publishes or discards. A status beyond that is ignored.
 */
function statusAfterReplacing(current: Story["status"], sent: unknown): Story["status"] {
  if (current === "published" || current === "discarded" || sent === undefined) return current;
  const wanted = cleanStatus(sent);
  return wanted === "idea" || wanted === "ready" ? wanted : current;
}

/**
 * The story Claude sent in place of the stored one (the same id, creation and feedback).
 *
 * @throws a 400 that says what is wrong, or the 409 of {@link assertCurrentVersion} when it starts from an older version.
 */
export function replacedStory(existing: Story, body: unknown, now: string, uploaded: UploadedFiles): Story {
  const sent = bodyObject(body);
  assertCurrentVersion(existing, sent.baseUpdatedAt, false, VERSION_WORDS);
  const status = statusAfterReplacing(existing.status, sent.status);
  const purpose = cleanPurpose(sent.purpose);
  return {
    id: existing.id,
    title: cleanTitle(sent.title),
    purpose,
    kind: cleanKind(sent.kind, purpose),
    status,
    why: cleanWhy(sent.why),
    scriptId: cleanScriptId(sent.scriptId),
    frames: cleanFrames(sent.frames, {
      storyId: existing.id,
      keepIds: true,
      previous: framesByIdOf(existing),
      uploaded,
    }),
    feedback: existing.feedback,
    createdAt: existing.createdAt,
    updatedAt: nextUpdatedAt(now, existing.updatedAt),
    publishedAt: publishedAtOf(status, existing, now),
  };
}

/**
 * The stored story with what the page changed: only the fields it sends (the screens, whole).
 *
 * @throws a 400 for a wrong value or no `baseUpdatedAt`, or the 409 of {@link assertCurrentVersion}.
 */
export function editedStory(existing: Story, body: unknown, now: string, uploaded: UploadedFiles): Story {
  const sent = bodyObject(body);
  assertCurrentVersion(existing, sent.baseUpdatedAt, true, VERSION_WORDS);
  const status = sent.status !== undefined ? cleanStatus(sent.status) : existing.status;
  const purpose = sent.purpose !== undefined ? cleanPurpose(sent.purpose) : existing.purpose;
  // changing the group alone keeps the kind only when it is of the new group; a kind sent goes by the group it ends in
  const keptKind = kindsOfPurpose(purpose).includes(existing.kind as never) ? existing.kind : "";
  return {
    ...existing,
    ...(sent.title !== undefined ? { title: cleanTitle(sent.title) } : {}),
    purpose,
    kind: sent.kind !== undefined ? cleanKind(sent.kind, purpose) : keptKind,
    status,
    ...(sent.why !== undefined ? { why: cleanWhy(sent.why) } : {}),
    ...(sent.scriptId !== undefined ? { scriptId: cleanScriptId(sent.scriptId) } : {}),
    ...(sent.frames !== undefined
      ? {
          frames: cleanFrames(sent.frames, {
            storyId: existing.id,
            keepIds: true,
            previous: framesByIdOf(existing),
            uploaded,
          }),
        }
      : {}),
    ...(sent.feedback !== undefined ? { feedback: editedFeedback(sent.feedback, existing.feedback) } : {}),
    updatedAt: nextUpdatedAt(now, existing.updatedAt),
    publishedAt: publishedAtOf(status, existing, now),
  };
}

const store = createDocumentStore<Story>({
  logName: { edit: "editStory", trash: "trashStory" },
  prefix: STORIES_PREFIX,
  trashPrefix: STORIES_TRASH_PREFIX,
  trashDays: STORIES_TRASH_DAYS,
  missingMessage: MISSING_STORY,
  notInTrashMessage: NOT_IN_TRASH,
  idInUseMessage: "Ya hay otra historia con ese id: no se pisa",
  onPurge: (env, purged) => deleteStoryFiles(env, purged.id),
});

/** The stories in the order the page shows them: the newest first. */
export const newestStoriesFirst = (stories: Story[]): Story[] =>
  [...stories].sort((first, second) => second.createdAt.localeCompare(first.createdAt));

/** Every story that is not in the trash, newest first. */
export async function readAllStories(env: Bindings): Promise<Story[]> {
  return newestStoriesFirst(await store.readAll(env));
}

/** The story with that id, or null. A live story marked as deleted is not there. */
export const readStory = store.read;
/** Saves a story. */
export const writeStory = store.write;
/**
 * Changes a stored story without ever overwriting a save that came in after the read (see `DocumentStore.edit`).
 *
 * @param change the stored story → the changed one (it throws the 400 or 409 of a wrong change); it may run more than once.
 */
export const editStory = store.edit;
/** Moves a story to the trash (7 days) and empties what has been there longer, with its files. */
export const trashStory = store.trash;
/** Brings a story back from the trash, as it was. */
export const restoreStory = store.restore;

/** Whether a script exists (a story says it goes with it). */
export async function scriptExists(env: Bindings, scriptId: string): Promise<boolean> {
  return (await env.VIDEOS.head(`${PRE_SCRIPTS}${scriptId}.json`)) !== null;
}
