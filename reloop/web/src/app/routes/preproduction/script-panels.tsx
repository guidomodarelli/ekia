/**
 * Everything of a script that is not its lines, on demand: a quiet row of buttons that stays at hand while the person
 * scrolls ({@link ScriptPanelBar}) and the one side panel they open ({@link ScriptPanelSheet}), with tabs to go from one
 * part to another without closing it.
 *
 * The fields inside save when they lose the focus, and closing or switching removes them before the browser moves it:
 * the panel takes the focus out first, so what was being typed is saved.
 */
import type { ReactNode } from "react";
import { Sheet } from "../../../ui/dialog.tsx";
import { Button } from "../../../ui/button.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../ui/tabs.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { MISSING_RESOURCE_MARK, SCRIPT_PANELS, type ScriptPanelId } from "./script-panel-model.ts";

/** The panel's content in the page (it floats outside the script's section): a field focused in it is being edited. */
export const SCRIPT_PANEL_ID = "panel-del-guion";

/** Saves the field being edited: they save on losing the focus. */
function leaveFocusedField(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * The buttons that open the panel.
 *
 * @param props the parts the script has, how many stories (null while unknown), whether the promised resource is
 *   missing and what to do when one is picked.
 * @returns the row.
 */
export function ScriptPanelBar({
  panels,
  storyCount,
  missingResource,
  onOpen,
}: {
  panels: readonly ScriptPanelId[];
  storyCount: number | null;
  missingResource: boolean;
  onOpen: (panel: ScriptPanelId) => void;
}) {
  return (
    <div className="sticky top-[61px] z-(--layer-page-raised) mt-4 flex flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-border bg-background py-1.5">
      <div role="group" aria-label="Más del guion" className="-ml-2 flex min-w-0 flex-wrap gap-x-1 gap-y-0.5">
        {panels.map((panel) => {
          const { label, Icon, hint } = SCRIPT_PANELS[panel];
          return (
            <Tooltip key={panel} label={hint} side="bottom">
              <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => onOpen(panel)}>
                <Icon aria-hidden="true" />
                {label}
                {panel === "stories" && storyCount ? (
                  <span className="text-muted-foreground tabular-nums">{storyCount}</span>
                ) : null}
                {panel === "resources" && missingResource ? (
                  <StatusBadge tone="review">{MISSING_RESOURCE_MARK}</StatusBadge>
                ) : null}
              </Button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The side panel.
 *
 * @param props the script's title (it names the panel), the parts it has, the open one (null: closed; one the script no
 *   longer has shows the first), what to do when it changes and how to draw each part.
 * @returns the panel (nothing in the page while closed).
 */
export function ScriptPanelSheet({
  title,
  panels,
  open,
  onChange,
  content,
}: {
  title: string;
  panels: readonly ScriptPanelId[];
  open: ScriptPanelId | null;
  onChange: (panel: ScriptPanelId | null) => void;
  content: Record<ScriptPanelId, ReactNode>;
}) {
  const shown = open && !panels.includes(open) ? panels[0] : open;
  return (
    <Sheet
      open={open !== null}
      onOpenChange={(nowOpen) => {
        if (nowOpen) return;
        leaveFocusedField();
        onChange(null);
      }}
      side="right"
      title={title}
      // the panel opens to read: the focus stays on it instead of going into its first field
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement | null)?.focus();
      }}
      className="overflow-hidden pb-0 outline-none data-[side=right]:w-full data-[side=right]:sm:max-w-[36rem]"
    >
      <Tabs
        id={SCRIPT_PANEL_ID}
        value={shown ?? ""}
        onValueChange={(value) => {
          leaveFocusedField();
          const picked = panels.find((panel) => panel === value);
          if (picked) onChange(picked);
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList
          aria-label="Partes del guion"
          className="flex-wrap gap-y-1 border-b border-border pb-1 group-data-horizontal/tabs:h-auto"
        >
          {panels.map((panel) => {
            const { label, Icon } = SCRIPT_PANELS[panel];
            return (
              <TabsTrigger key={panel} value={panel} className="h-8">
                <Icon aria-hidden="true" />
                {label}
              </TabsTrigger>
            );
          })}
        </TabsList>
        {panels.map((panel) => (
          <TabsContent
            key={panel}
            value={panel}
            className="-mx-4 min-h-0 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]"
          >
            {content[panel]}
          </TabsContent>
        ))}
      </Tabs>
    </Sheet>
  );
}
