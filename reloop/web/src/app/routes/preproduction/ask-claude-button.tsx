/** The button that copies a request for Claude's chat, the same in every part of a script: its icon and what it does. */
import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Button, type ButtonProps } from "../../../ui/button.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";

/**
 * The button.
 *
 * @param props its text, what a tap does (the page copies the request and says so), its look and whether it is off.
 * @returns the button with its tooltip.
 */
export function AskClaudeButton({
  children,
  onClick,
  variant = "outline",
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: ButtonProps["variant"];
  disabled?: boolean;
}) {
  return (
    <Tooltip label="Copia el pedido para el chat de Claude">
      <Button variant={variant} size="sm" disabled={disabled} onClick={onClick}>
        <Sparkles aria-hidden="true" />
        {children}
      </Button>
    </Tooltip>
  );
}
