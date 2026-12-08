/**
 * «Volver» at the top left: back in the history when the person came from a Lite screen, or to the list when they
 * opened the video or script directly (a link, the home screen).
 */
import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { IconButton } from "../../../ui/button.tsx";

/**
 * The back button.
 *
 * @param props where to go when there is nothing to go back to.
 * @returns the button.
 */
export function BackButton({ fallback }: { fallback: "/lite" | "/lite/guiones" | "/lite/historias" }) {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  return (
    <IconButton
      label="Volver"
      noTooltip
      size="icon-lg"
      icon={<ChevronLeft className="size-6" strokeWidth={2.3} />}
      className="flex-none"
      onClick={() => (canGoBack ? router.history.back() : void navigate({ to: fallback }))}
    />
  );
}
