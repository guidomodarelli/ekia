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
export function BackButton({ fallback }: { fallback: "/lite" | "/lite/guiones" }) {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  return (
    <IconButton
      label="Volver"
      noTooltip
      icon={<ChevronLeft className="size-[26px]" strokeWidth={2.3} />}
      className="size-11 flex-none rounded-xl text-brand hover:bg-transparent"
      onClick={() => (canGoBack ? router.history.back() : void navigate({ to: fallback }))}
    />
  );
}
