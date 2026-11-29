/**
 * What a list says when it has nothing (no videos in the folder, an empty trash, no scripts yet), on ReUI's empty:
 * centered text, an optional icon and an optional action. No dashed box around it (AGENTS.md, «Sin cards»).
 */
import type { ReactNode } from "react";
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
    <Empty className={className}>
      <EmptyHeader>
        {icon ? (
          <EmptyMedia variant="icon" aria-hidden="true">
            {icon}
          </EmptyMedia>
        ) : null}
        <EmptyTitle>{title}</EmptyTitle>
        {children ? <EmptyDescription>{children}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
