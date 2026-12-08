/**
 * The store of a kind of document that two writers meet in (the page and Claude): one JSON per document under a prefix
 * of the bucket, a trash that keeps the deleted ones for a while, and the saves that never overwrite one another. Series
 * and Historias are made with it ({@link createDocumentStore}).
 *
 * - A save that crosses another one reads again: the put only goes through if the document is still the version that
 *   was read (`etagMatches`), so a save never overwrites one that came in after its read ({@link DocumentStore.edit}).
 * - Deleting marks the live document with `deletedAt` (the commit: from there no edit goes through and every reader
 *   sees it as gone), copies it to the trash and removes the live one; a delete that stopped half way is finished by
 *   {@link DocumentStore.restore} from the marked document ({@link DocumentStore.trash}).
 */
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";

/** What every document of a store has. */
export interface StoredDocument {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Only in the trash (or marked for it): when it was deleted. */
  deletedAt?: string;
}

/** How a kind of document is kept. */
export interface DocumentStoreOptions<Doc extends StoredDocument> {
  /** The name of the operation in the log line of an error («editSeries»). */
  logName: { edit: string; trash: string };
  /** Where the live ones are (ends in `/`). */
  prefix: string;
  /** Where the deleted ones wait (ends in `/`). */
  trashPrefix: string;
  /** How many days a deleted one waits. */
  trashDays: number;
  /** The 404 for a document that is not there. */
  missingMessage: string;
  /** The 404 for a restore of one that is not in the trash. */
  notInTrashMessage: string;
  /** The 409 for a restore over a live document with the same id. */
  idInUseMessage: string;
  /** Called with each document that leaves the trash for good (what hangs from it, like its files, goes now). */
  onPurge?: (env: Bindings, purged: Doc) => Promise<void>;
}

const MILLISECONDS_PER_DAY = 86_400_000;
/** How many times a save that another one crossed reads again before giving up. */
const EDIT_ATTEMPTS = 12;
const jsonHeaders = { httpMetadata: { contentType: "application/json" } };

const waitBeforeRetrying = (attempt: number) =>
  new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));

/** What {@link createDocumentStore} gives. */
export interface DocumentStore<Doc extends StoredDocument> {
  /** The live document with that id, or null. One marked as deleted is not there. */
  read(env: Bindings, id: string): Promise<Doc | null>;
  /** Every live document, in no particular order. */
  readAll(env: Bindings): Promise<Doc[]>;
  /** Saves a document (a new one, or the whole of one). */
  write(env: Bindings, document: Doc): Promise<unknown>;
  /**
   * Changes a stored document without overwriting a save that came in after the read. `change` may run more than once:
   * it must not read the request body nor have effects outside the document.
   *
   * @throws the 404 of a missing document, what `change` threw, or an Error after the crossed attempts.
   */
  edit(env: Bindings, id: string, change: (existing: Doc) => Doc): Promise<Doc>;
  /**
   * Moves a document to the trash and empties what has been there for more than the days it waits.
   *
   * @throws the 404 of a missing (or already deleted) document.
   */
  trash(env: Bindings, id: string, now: string): Promise<void>;
  /**
   * Brings a document back from the trash, as it was.
   *
   * @throws a 404 when it is not in the trash and a 409 when a live one already has its id.
   */
  restore(env: Bindings, id: string): Promise<Doc>;
}

/**
 * Builds the store of a kind of document.
 *
 * @param options where and how it is kept.
 * @returns its operations.
 */
export function createDocumentStore<Doc extends StoredDocument>(
  options: DocumentStoreOptions<Doc>,
): DocumentStore<Doc> {
  const { logName, prefix, trashPrefix, trashDays, missingMessage } = options;
  const liveKey = (id: string) => `${prefix}${id}.json`;
  const trashKey = (id: string) => `${trashPrefix}${id}.json`;

  /** A document of the bucket, or null. A live one marked as deleted is not there. */
  async function readDocument(env: Bindings, key: string): Promise<Doc | null> {
    const stored = await env.VIDEOS.get(key);
    if (!stored) return null;
    const document = await stored.json<Doc>();
    return key.startsWith(prefix) && document.deletedAt ? null : document;
  }

  async function listDocuments(env: Bindings, under: string): Promise<Doc[]> {
    const documents: Doc[] = [];
    let cursor: string | undefined;
    do {
      const page = await env.VIDEOS.list({ prefix: under, ...(cursor ? { cursor } : {}) });
      for (const object of page.objects) {
        const document = await readDocument(env, object.key);
        if (document) documents.push(document);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return documents;
  }

  /** The live document of this id when it is marked as deleted (a delete that stopped before finishing), or null. */
  async function readMarked(env: Bindings, id: string): Promise<Doc | null> {
    const stored = await env.VIDEOS.get(liveKey(id));
    const document = stored ? await stored.json<Doc>() : null;
    return document?.deletedAt ? document : null;
  }

  const read: DocumentStore<Doc>["read"] = (env, id) => readDocument(env, liveKey(id));
  const write: DocumentStore<Doc>["write"] = (env, document) =>
    env.VIDEOS.put(liveKey(document.id), JSON.stringify(document), jsonHeaders);

  return {
    read,
    readAll: (env) => listDocuments(env, prefix),
    write,

    async edit(env, id, change) {
      const key = liveKey(id);
      for (let attempt = 0; attempt < EDIT_ATTEMPTS; attempt++) {
        const stored = await env.VIDEOS.get(key);
        const existing = stored ? await stored.json<Doc>() : null;
        if (!stored || !existing || existing.deletedAt) fail(404, missingMessage);
        const changed = change(existing);
        const written = await env.VIDEOS.put(key, JSON.stringify(changed), {
          ...jsonHeaders,
          onlyIf: { etagMatches: stored.etag },
        });
        if (written) return changed;
        await waitBeforeRetrying(attempt);
      }
      throw new Error(
        `${logName.edit}: no se pudo guardar ${key} después de ${EDIT_ATTEMPTS} intentos (demasiados cambios a la vez)`,
      );
    },

    async trash(env, id, now) {
      const key = liveKey(id);
      for (let attempt = 0; attempt < EDIT_ATTEMPTS; attempt++) {
        const stored = await env.VIDEOS.get(key);
        const document = stored ? await stored.json<Doc>() : null;
        if (!stored || !document || document.deletedAt) fail(404, missingMessage);
        const deleted = JSON.stringify({ ...document, deletedAt: now });
        // the commit: from here no edit goes through, and only the delete that made the mark goes on
        const marked = await env.VIDEOS.put(key, deleted, { ...jsonHeaders, onlyIf: { etagMatches: stored.etag } });
        if (marked) {
          await env.VIDEOS.put(trashKey(id), deleted, jsonHeaders);
          await env.VIDEOS.delete(key);
          const limit = new Date(Date.parse(now) - trashDays * MILLISECONDS_PER_DAY).toISOString();
          for (const old of await listDocuments(env, trashPrefix)) {
            if ((old.deletedAt ?? "") >= limit) continue;
            await env.VIDEOS.delete(trashKey(old.id));
            await options.onPurge?.(env, old);
          }
          return;
        }
        await waitBeforeRetrying(attempt);
      }
      throw new Error(
        `${logName.trash}: no se pudo borrar ${key} después de ${EDIT_ATTEMPTS} intentos (demasiados cambios a la vez)`,
      );
    },

    async restore(env, id) {
      // the copy of the trash, or the marked document if the delete stopped before copying it (the same version)
      const trashed = (await readDocument(env, trashKey(id))) ?? (await readMarked(env, id));
      if (!trashed) fail(404, options.notInTrashMessage);
      if (await read(env, id)) fail(409, options.idInUseMessage);
      const restored: Doc = { ...trashed };
      delete restored.deletedAt;
      await write(env, restored);
      await env.VIDEOS.delete(trashKey(id));
      return restored;
    },
  };
}

/** What a kind of document says when a save starts from an older version than the stored one. */
export interface VersionWords {
  /** «de la serie»: the document, as the messages name it. */
  ofTheDocument: string;
  /** The 409's message. */
  changedMeanwhile: string;
  /** The key the current document goes under in the 409's body. */
  conflictKey: string;
}

/**
 * Stops a save that starts from an older version than the stored one.
 *
 * @param existing the stored document.
 * @param base the `updatedAt` the writer had.
 * @param required whether a missing one is an error (the page always sends it).
 * @param words how this kind of document names itself in the errors.
 * @throws a 400 for a missing or malformed base, or a 409 with `{conflict: true, <conflictKey>: existing}` when the document changed.
 */
export function assertCurrentVersion(
  existing: StoredDocument,
  base: unknown,
  required: boolean,
  words: VersionWords,
): void {
  if (base === undefined || base === null) {
    if (required)
      fail(
        400,
        `Falta «baseUpdatedAt»: mandá el «updatedAt» ${words.ofTheDocument} que tenías, para no pisar un cambio más nuevo`,
      );
    return;
  }
  if (typeof base !== "string")
    fail(400, `«baseUpdatedAt» tiene que ser el «updatedAt» ${words.ofTheDocument}, como texto`);
  if (base !== existing.updatedAt) fail(409, words.changedMeanwhile, { conflict: true, [words.conflictKey]: existing });
}
