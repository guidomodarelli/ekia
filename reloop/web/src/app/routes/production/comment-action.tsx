/** Send a specific comment to the owner's review screen without copying its text into a URL. */
import { Bookmark } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { address, LocalLink } from "./links.tsx";

/** Link to the source and let the owner decide whether a change should be reused. */
export function CommentAction({ video, id, lite = false }: { video: string; id: string; lite?: boolean }) {
  if (!hasLocalWorkspace()) return null;
  return (
    <Button asChild variant="ghost" size={lite ? "sm" : "xs"}>
      <LocalLink href={address("lessons", lite, { video, comment: id })} aria-label="Cómo aplicar este comentario">
        <Bookmark aria-hidden="true" /> Aplicar…
      </LocalLink>
    </Button>
  );
}
