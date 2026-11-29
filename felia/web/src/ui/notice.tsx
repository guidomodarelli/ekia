/**
 * A notice inside the page (not floating), on ReUI's alert with its variants (`destructive`, `warning`, `info`,
 * `success`) and its type. The one change to ReUI's look is AGENTS.md's «Sin cards»: instead of ReUI's tinted box, a
 * rule of the variant's token on the left and the text. `tone`: `error` (it is an `alert`, read at once), `warning`,
 * `info` and `success` (a `status`).
 */
import type { ReactNode } from "react";
import { cn } from "cn";
import { Alert, AlertDescription, AlertTitle } from "./reui/alert.tsx";

/** The notice's kind. */
export type NoticeTone = "error" | "warning" | "info" | "success";

const TONE_VARIANT = { error: "destructive", warning: "warning", info: "info", success: "success" } as const;
const TONE_RULE: Record<NoticeTone, string> = {
  error: "border-l-destructive",
  warning: "border-l-warning",
  info: "border-l-info",
  success: "border-l-success",
};

/**
 * Shows `title` (what happened, as a sentence), an optional detail and an optional action under it.
 *
 * @param props the tone, the title, the detail (`children`) and the action (`action`: a {@link Button}).
 * @returns the notice.
 */
export function Notice({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: NoticeTone;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Alert
      variant={TONE_VARIANT[tone]}
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "my-4 flex flex-col items-start gap-2 rounded-none border-0 border-l-3 bg-transparent py-1 pr-0 pl-3.5 text-foreground",
        TONE_RULE[tone],
        className,
      )}
    >
      <AlertTitle className="line-clamp-none">{title}</AlertTitle>
      {children ? (
        <AlertDescription className="max-w-[35rem] [overflow-wrap:anywhere]">{children}</AlertDescription>
      ) : null}
      {action}
    </Alert>
  );
}
