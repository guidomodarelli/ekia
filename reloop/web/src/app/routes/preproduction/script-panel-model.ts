/**
 * The parts of a script that are not its lines, each with the same name and icon on both
 * the desktop and the phone: the post description, what is sent to who comments.
 * They all complement the script: none competes with it.
 */
import { Captions, Gift, type LucideIcon } from "lucide-react";

/** The parts, in the order they are shown. */
export type ScriptPanelId = "description" | "resources";

/** A part's name and icon. */
export interface ScriptPanelInfo {
  label: string;
  Icon: LucideIcon;
  /** What is inside, for who has not opened it yet. */
  hint: string;
}

export const SCRIPT_PANELS: Record<ScriptPanelId, ScriptPanelInfo> = {
  description: {
    label: "Descripción",
    Icon: Captions,
    hint: "El texto que acompaña al Reel",
  },
  resources: { label: "Para compartir", Icon: Gift, hint: "Los archivos y el mensaje para quien comenta" },
};

/** The short mark of a script that promises something and has no file to send. */
export const MISSING_RESOURCE_MARK = "Falta";

/**
 * The parts a script has: the resources only when it promises something.
 *
 * @param hasResources whether the script promises something or already has something loaded (`promisesResources`).
 */
export const scriptPanelIds = (hasResources: boolean): ScriptPanelId[] =>
  hasResources ? ["description", "resources"] : ["description"];
