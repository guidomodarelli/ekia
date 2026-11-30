/**
 * What Reloop's server gets from the Workers runtime (`wrangler.toml`): the bucket with the videos and every saved
 * document, the static files, the variables and the secrets of `.dev.vars`. And what each request carries along.
 */
import type { ExecutionContext, Fetcher, R2Bucket } from "@cloudflare/workers-types/index.ts";

/** The bindings and variables of `wrangler.toml` and `.dev.vars`. */
export interface Bindings {
  /** Everything Reloop keeps: videos (`v/`), metas (`m/`), thumbnails (`t/`) and the documents of each page. */
  VIDEOS: R2Bucket;
  /** The compiled pages and files (`dist/client`). */
  ASSETS: Fetcher;
  /** "1" on the computer: there is no login and the server only answers this computer (or the phone door). */
  LOCAL_MODE?: string;
  /** The owner's name on the computer (`.dev.vars`). */
  OWNER_NAME?: string;
  /** The key only the phone door (`tools/phone.py`) and Reloop know (`.dev.vars`). */
  PHONE_DOOR_KEY?: string;
  /** Off the computer: the people who can log in, `{"mail": {"name", "hash"}}`, and the guests apart. */
  USERS?: string;
  USERS_EXTRA?: string;
  /** Off the computer: the key that signs the session tokens. */
  SESSION_SECRET?: string;
  /** Workers AI (online only) or its REST API with a token, for transcribing and dictating. */
  AI?: { run(model: string, input: unknown): Promise<WhisperAnswer> };
  DEV_AI_TOKEN?: string;
  DEV_AI_ACCOUNT?: string;
}

/** What Whisper answers (Workers AI). */
export interface WhisperAnswer {
  text?: string;
  segments?: { start: number; end: number; text?: string }[];
}

/** Who is asking: the owner on the computer, or a logged-in person. */
export interface SessionUser {
  email: string;
  name: string;
}

/** What every request carries after the first middleware (`app.ts`). */
export interface Variables {
  /** The owner's name, cleaned (`OWNER_NAME`, «Vos» by default). */
  ownerName: string;
  /** Who is asking, or null without a valid session. */
  user: SessionUser | null;
}

/** Hono's environment for every route of Reloop. */
export interface ReloopEnv {
  Bindings: Bindings;
  Variables: Variables;
}

export type { ExecutionContext };
