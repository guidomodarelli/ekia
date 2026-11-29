/**
 * «Mandando a Claude…»: the pixel mascot jumping over a swaying bar, laid over what is being sent (the builder, the
 * preview, a confirmation) so it cannot be touched twice while the request goes out.
 */
import { cn } from "cn";
import { Mascot } from "./scale-icons.tsx";

/**
 * The overlay. It covers its nearest positioned ancestor.
 *
 * @param props what it says, whether it shows the bar, and the corner radius of what it covers.
 * @returns the overlay (a `status`, read by screen readers).
 */
export function SendingOverlay({
  text,
  withBar = true,
  className,
}: {
  text: string;
  withBar?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "absolute inset-0 z-(--layer-page-raised) flex flex-col items-center justify-center gap-[9px] bg-background/95",
        className,
      )}
    >
      <Mascot className="h-[66px] w-[88px] animate-mascot-jump [image-rendering:pixelated] motion-reduce:animate-none" />
      <p className="m-0 text-[11.5px] font-medium text-warning-foreground">{text}</p>
      {withBar ? (
        <div className="h-1 w-[150px] overflow-hidden rounded-full bg-warning/20" aria-hidden="true">
          <i className="block h-full w-[42%] animate-sway rounded-full bg-warning motion-reduce:animate-none" />
        </div>
      ) : null}
    </div>
  );
}
