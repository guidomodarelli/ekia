/**
 * The parts of a script that are not its lines, each with the name and the icon it has everywhere (its button, its tab
 * and the phone's button): what is needed to record, what is sent to who comments, what the script was asked
 * to do and, last, the Instagram stories that go with it. They all complement the script: none competes with it.
 */
import { Clapperboard, Gift, SlidersHorizontal, Smartphone, type LucideIcon } from "lucide-react";

/** The parts, in the order they are shown (the stories last: Guido, 08/12/2026: «es un complemento»). */
export type ScriptPanelId = "recording" | "resources" | "settings" | "stories";

/** A part's name and icon. */
export interface ScriptPanelInfo {
  label: string;
  Icon: LucideIcon;
  /** What is inside, for who has not opened it yet. */
  hint: string;
}

export const SCRIPT_PANELS: Record<ScriptPanelId, ScriptPanelInfo> = {
  recording: {
    label: "Para grabar",
    Icon: Clapperboard,
    hint: "Qué gancho grabar, qué preparar y en qué orden",
  },
  resources: { label: "Para compartir", Icon: Gift, hint: "Los archivos y el mensaje para quien comenta" },
  stories: { label: "Historias", Icon: Smartphone, hint: "Las historias de Instagram que acompañan al video" },
  settings: { label: "Idea y pedido", Icon: SlidersHorizontal, hint: "Para qué es, formato, pedido y tu idea" },
};

/** The short mark of a script that promises something and has no file to send. */
export const MISSING_RESOURCE_MARK = "Falta";

/**
 * The parts a script has: the resources only when it promises something.
 *
 * @param hasResources whether the script promises something or already has something loaded (`promisesResources`).
 */
export const scriptPanelIds = (hasResources: boolean): ScriptPanelId[] =>
  hasResources ? ["recording", "resources", "settings", "stories"] : ["recording", "settings", "stories"];
