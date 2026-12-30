import * as React from "react";
import { cn } from "cn";
import { Progress as ProgressPrimitive, ProgressIndicator } from "@ui-sdk/react/progress";

function Progress({ className, value, ...props }: React.ComponentProps<typeof ProgressPrimitive>) {
  return (
    <ProgressPrimitive
      data-slot="progress"
      value={value ?? null}
      className={cn("relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted", className)}
      {...props}
    >
      <ProgressIndicator data-slot="progress-indicator" className="h-full bg-primary transition-[width]" />
    </ProgressPrimitive>
  );
}

export { Progress };
