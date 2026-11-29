/**
 * How the video page's menus close (the ⋯ menu, the status menu, the speed menu): a click outside them or Esc.
 *
 * @param container the menu and its button (a click inside does not close it).
 * @param close what closes it.
 * @returns how to stop listening (for `onSettled`'s cleanup).
 */
export function listenForDismiss(container: () => Element | undefined, close: () => void): () => void {
  const onClick = (event: MouseEvent): void => {
    const box = container();
    if (box && !box.contains(event.target as Node)) close();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") close();
  };
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  return () => {
    document.removeEventListener("click", onClick);
    document.removeEventListener("keydown", onKey);
  };
}
