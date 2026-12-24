/**
 * The skills that learn from each video's feedback: the kit's and the ones the owner created
 * (`settings/custom-skills.json`, kept equal to `reloop/data/custom-skills.json` by `reloop.py skills`).
 */
import { SCALE_TITLE } from "../../comun/scale-labels.ts";
import type { Bindings } from "../env.ts";

/** The video's edit type = the Claude skill that learns from this feedback (what Claude reads in the feedback). */
export const KIT_SKILLS: Record<string, string> = {
  reel: "Reel (skill editar-reels)",
  "intro-podcast": "Intro de podcast (skill intro-podcast)",
  podcast: "Edición de podcast (skill editar-podcast)",
  "carrusel-podcast": "Video para carrusel (skill carrusel-de-video)",
  "ugly-ads": "Anuncio estilo ugly ads (skill ugly-ads)",
  ecommerce: "Anuncio de e-commerce (skill anuncios-ecommerce)",
  escala: `${SCALE_TITLE} (skill contenido-a-escala)`,
  historias: "Carrusel o historias (skill carruseles-e-historias)",
  otro: "Otro",
};
/** The short names of the dropdowns. */
const SKILL_SHORT_NAMES: Record<string, string> = {
  reel: "Reel",
  "intro-podcast": "Intro de podcast",
  podcast: "Edición de podcast",
  "carrusel-podcast": "Video para carrusel",
  "ugly-ads": "Anuncio ugly ads",
  ecommerce: "Anuncio de e-commerce",
  escala: SCALE_TITLE,
  historias: "Carrusel o historias",
  otro: "Otro",
};
export const CUSTOM_SKILLS_KEY = "settings/custom-skills.json";
/** A skill's value: lowercase, digits and dashes. */
export const SKILL_VALUE_PATTERN = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** One option of the skill dropdowns. */
export interface SkillOption {
  v: string;
  n: string;
  custom: boolean;
}

/** The owner's skills (only on the computer). A broken file counts as none. */
async function userSkills(env: Bindings): Promise<Record<string, string>> {
  if (env.LOCAL_MODE !== "1") return {};
  try {
    const stored = await env.VIDEOS.get(CUSTOM_SKILLS_KEY);
    const skills: unknown = stored ? await stored.json() : {};
    return skills && typeof skills === "object" && !Array.isArray(skills) ? (skills as Record<string, string>) : {};
  } catch (readError) {
    console.warn(`skills:userSkills ${CUSTOM_SKILLS_KEY} no se pudo leer: quedan solo las del kit`, readError);
    return {};
  }
}

/** For the dropdowns: the kit's, the owner's and «Otro» at the end. */
export async function skillOptions(env: Bindings): Promise<SkillOption[]> {
  const mine = await userSkills(env);
  const options: SkillOption[] = Object.entries(SKILL_SHORT_NAMES)
    .filter(([value]) => value !== "otro")
    .map(([value, name]) => ({ v: value, n: name, custom: false }));
  for (const [value, name] of Object.entries(mine)) {
    if (SKILL_VALUE_PATTERN.test(value) && !KIT_SKILLS[value])
      options.push({ v: value, n: String(name || value).slice(0, 60), custom: true });
  }
  options.push({ v: "otro", n: SKILL_SHORT_NAMES.otro!, custom: false });
  return options;
}

/** The name that goes in the feedback for Claude: it says which skill learns. Null for an unknown skill. */
export async function skillDisplayName(env: Bindings, value: unknown): Promise<string | null> {
  if (!value || typeof value !== "string") return null;
  if (KIT_SKILLS[value]) return KIT_SKILLS[value];
  const name = (await userSkills(env))[value];
  return name ? `${name} (tu skill ${value})` : null;
}

/** The custom skills `PUT /api/skills` keeps: valid values that are not the kit's, without `<>`. */
export function cleanCustomSkills(list: Record<string, unknown>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [value, name] of Object.entries(list).slice(0, 200)) {
    if (SKILL_VALUE_PATTERN.test(value) && !KIT_SKILLS[value])
      kept[value] =
        String(name || value)
          .replace(/[<>]/g, "")
          .trim()
          .slice(0, 60) || value;
  }
  return kept;
}

/** The skills that are not a video style (Variantes de video). */
const NON_STYLE_SKILLS = ["escala", "otro", "miniatura", "historias"];

/** A video style for Variantes de video: «Editado · Estilo Kallaway». */
export interface VideoStyle {
  v: string;
  n: string;
}

/** The video skills, with a short name (without «(tu skill …)»). */
export async function scaleStyles(env: Bindings): Promise<VideoStyle[]> {
  return (await skillOptions(env))
    .filter((option) => !NON_STYLE_SKILLS.includes(option.v))
    .map((option) => ({
      v: option.v,
      n: String(option.n || option.v)
        .replace(/\s*\((tu )?skill [^)]*\)\s*$/, "")
        .slice(0, 60),
    }));
}
