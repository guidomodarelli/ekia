/** The script and its related sections share the same space on the page, including in Lite. */
import { FileText } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "cn";
import { StatusBadge } from "../../../ui/status.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../ui/tabs.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { MISSING_RESOURCE_MARK, SCRIPT_PANELS, type ScriptPanelId } from "./script-panel-model.ts";

const SCRIPT_TAB = "script";
const TAB_STYLE =
  "h-auto flex-1 flex-col justify-start gap-1 self-stretch px-0 py-1 text-xs leading-tight text-balance whitespace-normal sm:h-8 sm:flex-none sm:flex-row sm:items-center sm:gap-1.5 sm:px-2 sm:text-sm sm:whitespace-nowrap";

/**
 * Keeps the editable lines mounted while another tab is active. Copy, recording and autosave read their current DOM,
 * even for folded hooks. Radix moves focus onto the selected tab before switching, saving fields that commit on blur.
 *
 * @param props The script, its available sections, their indicators and the selection (null for the script).
 * @returns Just the lines when there are no other sections to visit.
 */
export function ScriptTabs<Panel extends ScriptPanelId>({
  children,
  panels,
  storyCount,
  missingResource,
  open,
  onChange,
  content,
  lite = false,
}: {
  children: ReactNode;
  panels: readonly Panel[];
  storyCount: number | null;
  missingResource: boolean;
  open: Panel | null;
  onChange: (panel: Panel | null) => void;
  content: Record<Panel, ReactNode>;
  lite?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const unavailable = open !== null && !panels.includes(open);
  // An update can remove the selected resource or the last story. Adding it again must not interrupt reading.
  useEffect(() => {
    if (unavailable) onChange(null);
  }, [unavailable, onChange]);
  if (!panels.length) return children;
  const selected = unavailable ? SCRIPT_TAB : (open ?? SCRIPT_TAB);

  function selectSection(value: string) {
    // When the tab bar is pinned, align the next section beneath it without moving a page still at the top.
    if (bar.current && container.current) {
      const offset = container.current.getBoundingClientRect().top - bar.current.getBoundingClientRect().top;
      if (offset < 0) window.scrollBy({ top: offset, behavior: "instant" });
    }
    onChange(panels.find((panel) => panel === value) ?? null);
  }

  return (
    <Tabs
      ref={container}
      value={selected}
      onValueChange={selectSection}
      className={cn("min-w-0 gap-0", !lite && "mt-4")}
    >
      <TabsList
        ref={bar}
        aria-label="Partes del guion"
        className={cn(
          "sticky z-(--layer-page-raised) gap-x-0 sm:flex-wrap sm:gap-x-1 sm:gap-y-2 border-b border-border bg-background px-0 py-1 group-data-horizontal/tabs:h-auto",
          lite ? "top-[env(safe-area-inset-top,0px)] mb-4 px-3" : "top-[61px]",
        )}
      >
        <TabsTrigger value={SCRIPT_TAB} className={TAB_STYLE}>
          <FileText aria-hidden="true" />
          Guion
        </TabsTrigger>
        {panels.map((panel) => {
          const { label, Icon, hint } = SCRIPT_PANELS[panel];
          const missing = panel === "resources" && missingResource;
          return (
            <Tooltip key={panel} label={hint} className={selected === panel ? "hidden" : "data-closed:hidden"}>
              <TabsTrigger value={panel} className={TAB_STYLE}>
                <Icon aria-hidden="true" className={missing ? "hidden sm:block" : undefined} />
                <span className="max-sm:order-last">
                  {label}
                  {panel === "stories" && storyCount ? (
                    <span className="ml-1 text-muted-foreground tabular-nums">{storyCount}</span>
                  ) : null}
                </span>
                {missing ? (
                  <StatusBadge tone="review" className="max-sm:h-4 max-sm:text-[0.65rem]">
                    {MISSING_RESOURCE_MARK}
                  </StatusBadge>
                ) : null}
              </TabsTrigger>
            </Tooltip>
          );
        })}
      </TabsList>
      <TabsContent value={SCRIPT_TAB} forceMount hidden={selected !== SCRIPT_TAB} className="min-w-0 text-base">
        {children}
      </TabsContent>
      {panels.map((panel) => (
        <TabsContent key={panel} value={panel} className={cn("min-w-0 wrap-anywhere", lite ? "px-4" : "pt-4 pb-10")}>
          {content[panel]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
