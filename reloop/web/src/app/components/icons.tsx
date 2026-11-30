/**
 * The line icons the app's pages share (the same drawings the old pages had inline). Each one is decorative
 * (`aria-hidden`): the button or link around it carries the name. They are Reloop's own drawings (the sidebar's
 * sections, the library's actions); a generic icon with no Reloop drawing comes from `lucide-react`, ReUI's set.
 */
import type { ReactNode } from "react";

/** What every icon accepts: a class for its size and color. */
interface IconProps {
  className?: string | undefined;
}

/** The size the old pages gave the icons (`.ic`). */
const ICON_SIZE = "size-[18px] shrink-0";

function Svg(props: IconProps & { children: ReactNode; strokeWidth?: string; fill?: string }) {
  return (
    <svg
      className={props.className ?? ICON_SIZE}
      viewBox="0 0 24 24"
      fill={props.fill ?? "none"}
      stroke="currentColor"
      strokeWidth={props.strokeWidth ?? "1.7"}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

export const LibraryIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m10 9.5 4.5 2.5-4.5 2.5z" />
  </Svg>
);

export const FolderIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
);

export const ScriptsIcon = (props: IconProps) => (
  <Svg {...props}>
    <path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A.5.5 0 0 1 6 20z" />
    <path d="M9 11h7M9 14.5h7M9 18h4" />
  </Svg>
);

export const StudioIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9.5h18M10 9.5V21" />
  </Svg>
);

export const ScaleIcon = (props: IconProps) => (
  <Svg {...props}>
    <rect x="3" y="9" width="6" height="6" rx="1.5" />
    <rect x="15" y="3" width="6" height="5" rx="1.5" />
    <rect x="15" y="9.5" width="6" height="5" rx="1.5" />
    <rect x="15" y="16" width="6" height="5" rx="1.5" />
    <path d="M9 12h3m0 0V5.5h3M12 12h3m-3 0v6.5h3" />
  </Svg>
);

export const PlusIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.9">
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const TrashIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.8">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </Svg>
);

export const MenuIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.9">
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);

export const CloseIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.9">
    <path d="m6 6 12 12M18 6 6 18" />
  </Svg>
);

export const SearchIcon = (props: IconProps) => (
  <Svg {...props}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Svg>
);

export const PinIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.9">
    <path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />
  </Svg>
);

export const LinkIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.9">
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
);

export const MoreIcon = (props: IconProps) => (
  <svg className={props.className ?? ICON_SIZE} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5.5" cy="12" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="18.5" cy="12" r="1.7" />
  </svg>
);

export const CheckIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="3">
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);

export const SelectIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.8">
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </Svg>
);

export const StatusIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.8">
    <circle cx="12" cy="12" r="8" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </Svg>
);

export const GridIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.8">
    <rect x="4" y="4" width="7" height="7" rx="1.5" />
    <rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
  </Svg>
);

export const ListIcon = (props: IconProps) => (
  <Svg {...props} strokeWidth="1.8">
    <path d="M9 6h11M9 12h11M9 18h11" />
    <circle cx="4.5" cy="6" r=".9" fill="currentColor" />
    <circle cx="4.5" cy="12" r=".9" fill="currentColor" />
    <circle cx="4.5" cy="18" r=".9" fill="currentColor" />
  </Svg>
);
