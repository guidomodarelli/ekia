import type { MiddlewareHandler } from "hono";
import type { ReloopEnv } from "../env.ts";
import { checkedThread } from "../storage/document-chat.ts";

type ThreadInput = { in: { query?: { thread?: string } }; out: { query: { thread: string | undefined } } };

/** Accepts one optional conversation id. Rejects duplicate parameters instead of choosing one. */
export const chatThread: MiddlewareHandler<ReloopEnv, string, ThreadInput> = async (c, next) => {
  const values = c.req.queries("thread");
  const thread = checkedThread(values?.length === 1 ? values[0] : values);
  c.req.addValidatedData("query", { thread });
  await next();
};
