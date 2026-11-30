/** The Worker's entry (`main` in `reloop/wrangler.toml`): Reloop's Hono app. */
import { app } from "./app.ts";

export type { AppType } from "./app.ts";
export default app;
