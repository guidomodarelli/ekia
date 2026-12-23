/** The button that asks Claude for something, the same in every part of a script. */
import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Button, type ButtonProps } from "../../../ui/button.tsx";

/**
 * The button.
 *
 * @param props its text, what a tap does (the page sends the request and shows where it stands), its look and whether it
 *   is off.
 * @returns the button.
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
    <Button variant={variant} size="sm" disabled={disabled} onClick={onClick}>
      <Sparkles aria-hidden="true" />
      {children}
    </Button>
  );
}
