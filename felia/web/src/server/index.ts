/** The Worker's entry (`main` in `felia/wrangler.toml`): Felia's Hono app. */
import { app } from "./app.ts";

export type { AppType } from "./app.ts";
export default app;
