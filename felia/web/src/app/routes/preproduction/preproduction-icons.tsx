/** The icons only Guiones uses (the same drawings as the old page). Decorative: the button around carries the name. */

/** What every icon accepts: a class for its size and color. */
interface IconProps {
  className?: string | undefined;
}

const STROKE = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const MicrophoneIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" {...STROKE} strokeWidth="2" aria-hidden="true">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <path d="M12 19v3" />
  </svg>
);

export const SendIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" {...STROKE} strokeWidth="2.4" aria-hidden="true">
    <path d="M12 19V5m0 0-6 6m6-6 6 6" />
  </svg>
);

export const StopIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
  </svg>
);

export const SparklesIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M10 2.5 11.9 8.1 17.5 10l-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z" />
    <path d="m18.5 13.5.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" />
  </svg>
);
