/**
 * Keeps the context fields and their limits consistent between the page and the Worker.
 * @module production/constants/brief
 */
import type { Brief } from "../workspace.ts";

export const briefFields = {
  audience: "Para quién",
  goal: "Para qué",
  action: "Qué tiene que hacer al final",
} satisfies Record<keyof Brief, string>;

export const briefLimits = { paragraph: 1500, resources: 100, source: 240, remember: 10 };
export const emptyBrief: Brief = { audience: "", goal: "", action: "" };
