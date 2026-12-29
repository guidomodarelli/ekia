import type { ReactNode } from "react";
import { cn } from "cn";
import { Timeline as ReuiTimeline, TimelineIndicator, TimelineItem, TimelineSeparator } from "./reui/timeline.tsx";

/** A history is navigable in either direction. Selection never marks earlier entries as completed. */
export function Timeline({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ReuiTimeline value={0} role="list" aria-label={label}>
      {children}
    </ReuiTimeline>
  );
}

export function TimelineEntry({ step, current, children }: { step: number; current: boolean; children: ReactNode }) {
  return (
    <TimelineItem
      role="listitem"
      step={step}
      className="group-data-[orientation=vertical]/timeline:ms-5 group-data-[orientation=vertical]/timeline:not-last:pb-2"
    >
      <TimelineSeparator className="bg-border group-data-[orientation=vertical]/timeline:-left-3 group-data-[orientation=vertical]/timeline:top-4 group-data-[orientation=vertical]/timeline:h-full group-data-[orientation=vertical]/timeline:translate-y-0" />
      <TimelineIndicator
        className={cn(
          "size-2.5 group-data-[orientation=vertical]/timeline:-left-3 group-data-[orientation=vertical]/timeline:top-3",
          current ? "border-primary bg-primary" : "border-muted-foreground bg-background",
        )}
      />
      <div className="flex items-start gap-1">{children}</div>
    </TimelineItem>
  );
}
