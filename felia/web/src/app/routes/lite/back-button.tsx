/**
 * «Volver» at the top left: back in the history when the person came from a Lite screen, or to the list when they
 * opened the video or script directly (a link, the home screen).
 */
import { useCanGoBack, useNavigate, useRouter } from "@tanstack/solid-router";
import type { JSX } from "@solidjs/web";
import { BackIcon } from "./lite-icons.tsx";
import styles from "./lite.module.css";

/**
 * The back button.
 *
 * @param props where to go when there is nothing to go back to.
 * @returns the button.
 */
export function BackButton(props: { fallback: "/lite" | "/lite/guiones" }): JSX.Element {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  return (
    <button
      type="button"
      class={[styles.iconButton, styles.backButton]}
      aria-label="Volver"
      onClick={() => (canGoBack() ? router.history.back() : void navigate({ to: props.fallback }))}
    >
      <BackIcon />
    </button>
  );
}
