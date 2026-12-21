/**
 * The frame every page of the app shares: the paper background with Reloop's font, the providers the shared components
 * need once (tooltips, confirmations, the Contenido a escala project dialogs), the notices at the bottom (`notify` from ui/toaster.tsx) and the floating
 * «Claude atento» button every Reloop page has. Loading and errors: each page shows its own state from its queries; an
 * error nobody caught while rendering goes to the router's boundary (routes/root.tsx), inside this frame.
 */
import type { ReactNode } from "react";
import { ConfirmProvider } from "../../ui/confirm-dialog.tsx";
import { Toaster } from "../../ui/toaster.tsx";
import { TooltipProvider } from "../../ui/tooltip.tsx";
import { ClaudeAttentiveProvider } from "./claude-attentive-dock.tsx";
import { hasLocalWorkspace } from "../lib/device.ts";
import { QuickRequest } from "../routes/production/quick-request.tsx";
import { ProjectDialogsProvider } from "./project-dialogs.tsx";

/**
 * Wraps the current page (the router's `<Outlet />`).
 *
 * @param props the page.
 * @returns the layout.
 */
export function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-background font-sans text-foreground">
      <TooltipProvider>
        <ConfirmProvider>
          <ClaudeAttentiveProvider>
            <ProjectDialogsProvider>
              {children}
              {hasLocalWorkspace() ? <QuickRequest /> : null}
            </ProjectDialogsProvider>
          </ClaudeAttentiveProvider>
        </ConfirmProvider>
      </TooltipProvider>
      <Toaster />
    </div>
  );
}
