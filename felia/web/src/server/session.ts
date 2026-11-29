/**
 * Who is asking. On the computer (`LOCAL_MODE=1`) there is no login: the owner is always in, because the server only
 * answers this computer or the phone door. Off the computer, a token signed with `SESSION_SECRET` that `/api/login`
 * gives: `USERS = {"mail": {"name": "…", "hash": "sha256(PASSWORD_SALT + password)"}}`, plus the guests of `USERS_EXTRA`.
 */
import type { Bindings, SessionUser } from "./env.ts";

const PASSWORD_SALT = "login:";
const SESSION_DAYS = 90;
const encoder = new TextEncoder();

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

async function sign(env: Bindings, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

/** A person who can log in. */
interface StoredUser {
  name: string;
  hash: string;
}

/** `USERS` and `USERS_EXTRA` together; if a mail is in both, `USERS` wins. A secret that is not JSON counts as empty. */
function allUsers(env: Bindings): Record<string, StoredUser> {
  const parse = (text: string | undefined): Record<string, StoredUser> => {
    try {
      return JSON.parse(text || "{}") as Record<string, StoredUser>;
    } catch (parseError) {
      console.warn("session:allUsers un secreto de usuarios no es JSON: se toma como vacío", parseError);
      return {};
    }
  };
  return { ...parse(env.USERS_EXTRA), ...parse(env.USERS) };
}

/** The owner's name for the pages: `OWNER_NAME` without characters that could break a page, «Vos» by default. */
export function ownerNameOf(env: Bindings): string {
  return (
    String(env.OWNER_NAME || "Vos")
      .replace(/[<>&"\\]/g, "")
      .trim()
      .slice(0, 60) || "Vos"
  );
}

/**
 * Who sends `request`, or null.
 *
 * @param request the request.
 * @param env the bindings.
 * @param ownerName the owner's name (on the computer, the owner is the one asking).
 * @returns the person.
 */
export async function userFrom(request: Request, env: Bindings, ownerName: string): Promise<SessionUser | null> {
  if (env.LOCAL_MODE === "1") return { email: "local", name: ownerName };
  const token = (request.headers.get("authorization") || "").replace("Bearer ", "");
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  if ((await sign(env, body)) !== signature) return null;
  const [email = "", expires] = atob(body).split("|");
  if (Date.now() > Number(expires)) return null;
  const users = allUsers(env);
  const user = users[email];
  return user ? { email, name: user.name } : null;
}

/**
 * Checks a login and gives its token, or null when the mail or the password is wrong.
 *
 * @param env the bindings.
 * @param email what the person typed.
 * @param password what the person typed.
 * @returns the token and the person's name.
 */
export async function logIn(
  env: Bindings,
  email: unknown,
  password: unknown,
): Promise<{ token: string; name: string } | null> {
  const mail = String(email || "")
    .toLowerCase()
    .trim();
  const user = allUsers(env)[mail];
  if (!user || (await sha256(PASSWORD_SALT + String(password))) !== user.hash) return null;
  const body = btoa(`${mail}|${Date.now() + SESSION_DAYS * 864e5}`);
  return { token: `${body}.${await sign(env, body)}`, name: user.name };
}
