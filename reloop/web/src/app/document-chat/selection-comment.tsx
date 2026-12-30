import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MessageSquare } from "lucide-react";
import { CHAT_FIELD_ATTRIBUTE } from "./selection-place.ts";
import { Button } from "../../ui/button.tsx";
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover.tsx";

/** Keep the native selection until the person chooses to write a comment. */
export function SelectionComment({
  children,
  dock,
  range,
  onDismiss,
  onComment,
}: {
  children: ReactNode;
  dock: RefObject<HTMLElement | null>;
  range: Range;
  onDismiss: () => void;
  onComment: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<"top" | "bottom">("bottom");
  const editing = !!children;
  const [bottom, setBottom] = useState(0);
  useLayoutEffect(() => {
    const chat = dock.current;
    if (!chat) return;
    // The selection actions may grow the dock after the last selectionchange.
    const place = () => {
      setBottom(chat.offsetHeight);
      const rect = range.getBoundingClientRect();
      const below = chat.getBoundingClientRect().top - rect.bottom;
      const covered = 8 - below;
      const height = content.current?.scrollHeight ?? 0;
      setSide(editing && below < height + 14 && rect.top > below ? "top" : "bottom");
      if (covered > 0) window.scrollBy({ top: covered, behavior: "instant" });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(chat);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [dock, range, editing]);
  useLayoutEffect(() => {
    if (children) return;
    const reach = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.shiftKey || event.defaultPrevented || document.activeElement === button.current)
        return;
      if (!button.current || getComputedStyle(button.current).visibility !== "visible") return;
      const rect = button.current.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
      button.current.focus({ preventScroll: true });
      if (document.activeElement === button.current) event.preventDefault();
    };
    document.addEventListener("keydown", reach);
    return () => document.removeEventListener("keydown", reach);
  }, [children]);
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <PopoverAnchor virtualRef={{ current: range }} />
      <PopoverContent
        aria-label="Selección de texto"
        ref={content}
        side={side}
        sideOffset={6}
        collisionPadding={{ top: 12, right: 12, bottom: bottom + 8, left: 12 }}
        onPointerDownOutside={(event) => {
          // Radix defers dismissal until click, after the browser has expanded the selection.
          if (editing || !(event.target instanceof Element)) return;
          const field = event.target.closest(`[${CHAT_FIELD_ATTRIBUTE}]`);
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed && field?.contains(selection.anchorNode)) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={() => {
          if (document.activeElement === button.current) {
            const node = range.startContainer;
            (node instanceof Element ? node : node.parentElement)
              ?.closest<HTMLElement>("[contenteditable]")
              ?.focus({ preventScroll: true });
          }
        }}
        className={
          children ? "w-80 max-w-[calc(100vw-1.5rem)] gap-2 p-3 duration-0 [&_form]:mb-0" : "w-auto p-0.5 duration-0"
        }
        hideWhenDetached
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {children ?? (
          <Button
            ref={button}
            data-comment-selection=""
            variant="ghost"
            size="sm"
            className="pointer-coarse:min-h-10"
            onKeyDown={(event) => {
              if (event.key === "Tab") event.stopPropagation();
            }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onComment}
          >
            <MessageSquare aria-hidden />
            Comentar
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
