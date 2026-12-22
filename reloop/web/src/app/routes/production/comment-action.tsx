/** Turn a comment into a request, ready to send. Its text travels in the history entry, never in the URL. */
import { useNavigate } from "@tanstack/react-router";
import { Send } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { newDraft } from "./draft.ts";
import { address } from "./links.tsx";

const secondsLabel = (seconds: number) => seconds.toLocaleString("es-AR", { maximumFractionDigits: 3 }) + " s";

/**
 * @param props.video - Id of the commented video.
 * @param props.title - Its title, so the request says which version it corrects.
 * @param props.comment - Moment or range, and what to change.
 * @param props.lite - Whether the request opens in the phone's pages.
 */
export function CommentAction({
  video,
  title,
  comment,
  lite = false,
}: {
  video: string;
  title: string;
  comment: { t: number; out?: number | null | undefined; text?: string | undefined };
  lite?: boolean;
}) {
  const navigate = useNavigate();
  if (!hasLocalWorkspace() || !comment.text?.trim()) return null;
  const text = comment.text.trim();
  function ask() {
    const { t: start, out: end } = comment;
    const moment =
      end != null && end > start
        ? "De " + secondsLabel(start) + " a " + secondsLabel(end)
        : "En " + secondsLabel(start);
    const resource = "video:" + video;
    void navigate({
      href: address("create", lite, { resource, kind: "edit" }),
      state: { productionDraft: newDraft(text, { resource, location: moment + " · " + (title || video) }) },
    });
  }
  return (
    <Button variant="ghost" size={lite ? "sm" : "xs"} aria-label="Pedirle este cambio a Claude" onClick={ask}>
      <Send aria-hidden="true" /> Pedir el cambio
    </Button>
  );
}
