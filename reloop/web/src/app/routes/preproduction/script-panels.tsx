/** Secondary information in the editor's aside. Lite also places the script itself in the first tab. */
import { FileText } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "cn";
import { StatusBadge } from "../../../ui/status.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../ui/tabs.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { MISSING_RESOURCE_MARK, SCRIPT_PANELS, type ScriptPanelId } from "./script-panel-model.ts";

const SCRIPT_TAB = "script";
const TAB_STYLE =
  "h-auto min-w-0 flex-1 flex-col justify-start gap-1 self-stretch px-0 py-1 text-xs leading-tight text-balance whitespace-normal";

/**
 * Keeps the summary (the script itself in Lite) mounted when switching panels. A wide aside scrolls independently from the page.
 * @param props - First panel, available sections, resource warning and selection.
 * @returns The tabs or just the first panel when no extra sections apply.
 */
export function ScriptTabs<Panel extends ScriptPanelId>({
  children,
  panels,
  missingResource,
  open,
  onChange,
  content,
  lite = false,
}: {
  children: ReactNode;
  panels: readonly Panel[];
  missingResource: boolean;
  open: Panel | null;
  onChange: (panel: Panel | null) => void;
  content: Record<Panel, ReactNode>;
  lite?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const unavailable = open !== null && !panels.includes(open);
  // An update can remove the selected resource. Adding it again must not interrupt reading.
  useEffect(() => {
    if (unavailable) onChange(null);
  }, [unavailable, onChange]);
  if (!panels.length) return children;
  const selected = unavailable ? SCRIPT_TAB : (open ?? SCRIPT_TAB);

  function selectSection(value: string) {
    // When the tab bar is pinned, align the next section beneath it without moving a page still at the top.
    if (bar.current && container.current) {
      const offset = container.current.getBoundingClientRect().top - bar.current.getBoundingClientRect().top;
      const aside = container.current.closest("aside");
      if (aside && aside.scrollHeight > aside.clientHeight) aside.scrollTop = 0;
      else if (offset < 0) window.scrollBy({ top: offset, behavior: "instant" });
    }
    onChange(panels.find((panel) => panel === value) ?? null);
  }

  const tabClass = cn(
    TAB_STYLE,
    lite && "sm:h-8 sm:flex-none sm:flex-row sm:items-center sm:gap-1.5 sm:px-2 sm:text-sm sm:whitespace-nowrap",
  );
  return (
    <Tabs ref={container} value={selected} onValueChange={selectSection} className="min-w-0 gap-0">
      <TabsList
        ref={bar}
        aria-label="Partes del guion"
        className={cn(
          "sticky z-(--layer-page-raised) gap-x-0 border-b border-border bg-background px-0 py-1 group-data-horizontal/tabs:h-auto",
          lite
            ? "top-[env(safe-area-inset-top,0px)] mb-4 px-3 sm:flex-wrap sm:gap-x-1 sm:gap-y-2"
            : "top-[61px] mb-4 xl:top-0",
        )}
      >
        <TabsTrigger value={SCRIPT_TAB} className={tabClass}>
          <FileText aria-hidden="true" />
          {lite ? "Guion" : "Resumen"}
        </TabsTrigger>
        {panels.map((panel) => {
          const { label, Icon, hint } = SCRIPT_PANELS[panel];
          const missing = panel === "resources" && missingResource;
          return (
            <Tooltip key={panel} label={hint} className={selected === panel ? "hidden" : "data-closed:hidden"}>
              <TabsTrigger value={panel} className={tabClass}>
                <Icon aria-hidden="true" className={missing ? (lite ? "hidden sm:block" : "hidden") : undefined} />
                <span className={lite ? "max-sm:order-last" : "order-last"}>{label}</span>
                {missing ? (
                  <StatusBadge
                    tone="review"
                    className={lite ? "max-sm:h-4 max-sm:text-[0.65rem]" : "h-4 text-[0.65rem]"}
                  >
                    {MISSING_RESOURCE_MARK}
                  </StatusBadge>
                ) : null}
              </TabsTrigger>
            </Tooltip>
          );
        })}
      </TabsList>
      <TabsContent
        value={SCRIPT_TAB}
        forceMount
        hidden={selected !== SCRIPT_TAB}
        className={cn("min-w-0", lite && "text-base")}
      >
        {children}
      </TabsContent>
      {panels.map((panel) => (
        <TabsContent
          key={panel}
          value={panel}
          className={cn("min-w-0 wrap-anywhere", lite ? "px-4" : "pb-2 text-foreground")}
        >
          {content[panel]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
