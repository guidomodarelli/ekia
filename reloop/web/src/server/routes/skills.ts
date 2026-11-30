/** Your skills: the list to choose from when reviewing; `reloop.py` keeps it equal to `reloop/data/custom-skills.json`. */
import { Hono } from "hono";
import type { ReloopEnv } from "../env.ts";
import { fail, jsonBody, objectOrNull, sendJson } from "../http.ts";
import { requireOwner, onlyOnTheComputer, PHONE_DOOR_HEADER } from "../middleware.ts";
import { CUSTOM_SKILLS_KEY, cleanCustomSkills, skillOptions } from "../storage/skills.ts";

export const skillsRoutes = new Hono<ReloopEnv>()
  .use("/api/skills", onlyOnTheComputer, requireOwner)
  .get("/api/skills", async (c) => sendJson(c, { skills: await skillOptions(c.env) }))
  .put("/api/skills", jsonBody<Record<string, string>>(), async (c) => {
    // only from the computer: the phone door adds its header
    if (c.req.header(PHONE_DOOR_HEADER)) fail(403, "Tus skills se suman desde la compu, pidiéndoselo a Claude");
    const list = objectOrNull(c.req.valid("json"));
    if (!list) fail(400, "lista");
    await c.env.VIDEOS.put(CUSTOM_SKILLS_KEY, JSON.stringify(cleanCustomSkills(list)), {
      httpMetadata: { contentType: "application/json" },
    });
    return sendJson(c, { ok: true as const, skills: await skillOptions(c.env) });
  });
