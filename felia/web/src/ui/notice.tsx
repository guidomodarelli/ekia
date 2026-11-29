/**
 * A notice inside the page (not floating), on ReUI's alert: a colored rule on the left and the text, not a box (AGENTS.md,
 * «Sin cards»). `tone`: `error` (it is an `alert`, read at once), `warning`, `info` and `success` (a `status`).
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
  info: "border-l-brand",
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
        "my-4 flex flex-col items-start gap-2 rounded-none border-0 border-l-3 bg-transparent py-1 pr-0 pl-3.5 text-ink",
        TONE_RULE[tone],
        className,
      )}
    >
      <AlertTitle className="line-clamp-none text-[15px] leading-snug font-semibold">{title}</AlertTitle>
      {children ? (
        <AlertDescription className="max-w-[35rem] text-sm leading-normal [overflow-wrap:anywhere] text-ink-soft">
          {children}
        </AlertDescription>
      ) : null}
      {action}
    </Alert>
  );
}
