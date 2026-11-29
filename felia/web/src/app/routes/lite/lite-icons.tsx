/** The line icons Felia Lite uses (the same drawings as the old page). They are decorative: the text says what it does. */
import type { JSX } from "@solidjs/web";

type IconProps = { class?: string | undefined };

const stroke = { fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round" } as const;

export const ChevronRightIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2.4" aria-hidden="true">
    <path d="m9 5 7 7-7 7" />
  </svg>
);
export const ChevronDownIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2.4" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const BackIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2.3" aria-hidden="true">
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const SearchIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2.2" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </svg>
);
export const ReviewIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m10 9.5 4.5 2.5-4.5 2.5z" />
  </svg>
);
export const ScriptIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A.5.5 0 0 1 6 20z" />
    <path d="M9 11h7M9 14.5h7M9 18h4" />
  </svg>
);
export const CheckIcon = (props: IconProps & { width?: string | undefined }): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width={props.width ?? "3.2"} aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const TrashIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2" aria-hidden="true">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </svg>
);
export const PencilIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </svg>
);
export const MenuIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2.1" aria-hidden="true">
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);
export const PlayIcon = (props: IconProps & { color?: string | undefined }): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" fill={props.color ?? "currentColor"} aria-hidden="true">
    <path d="M7 4.5v15l13-7.5z" />
  </svg>
);
export const PauseIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="4.5" width="4" height="15" rx="1" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" />
  </svg>
);
export const RectangleIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <rect x="4" y="6" width="16" height="12" rx="1.5" />
  </svg>
);
export const EllipseIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <ellipse cx="12" cy="12" rx="8.5" ry="6.5" />
  </svg>
);
export const UndoIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2.3" aria-hidden="true">
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);
export const MicIcon = (props: IconProps): JSX.Element => (
  <svg class={props.class} viewBox="0 0 24 24" {...stroke} stroke-width="2" aria-hidden="true">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <path d="M12 19v3" />
  </svg>
);
