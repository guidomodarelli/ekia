/**
 * What a list says when it has nothing (no videos in the folder, an empty trash, no scripts yet), on ReUI's empty:
 * centered text, an optional icon and an optional action. No dashed box around it (AGENTS.md, «Sin cards»).
 */
import type { ReactNode } from "react";
import { cn } from "cn";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./reui/empty.tsx";

/**
 * The empty state.
 *
 * @param props the title, the detail (`children`), an icon and an action.
 * @returns the empty state.
 */
export function EmptyState({
  title,
  children,
  icon,
  action,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Empty className={cn("border-0 px-4 py-12", className)}>
      <EmptyHeader>
        {icon ? (
          <EmptyMedia variant="icon" className="bg-transparent text-ink-mute" aria-hidden="true">
            {icon}
          </EmptyMedia>
        ) : null}
        <EmptyTitle className="text-base font-semibold text-ink">{title}</EmptyTitle>
        {children ? <EmptyDescription className="text-sm text-ink-soft">{children}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
