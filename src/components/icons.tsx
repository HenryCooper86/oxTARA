// Minimal inline SVG icon set
import React from "react";

export function Icon({ children, size = 18, className = "", strokeWidth = 1.7 }: {
  children: React.ReactNode; size?: number; className?: string; strokeWidth?: number;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
  // `Icon` itself does not consume or forward this — it is accepted here only so
  // TypeScript matches the small set of call sites that already pass it (a
  // pre-existing no-op, unchanged by this typing pass).
  style?: React.CSSProperties;
}

export const IconDashboard = (p: IconProps) => (
  <Icon {...p}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></Icon>
);
export const IconCar = (p: IconProps) => (
  <Icon {...p}><path d="M5 13l1.5-4.5A2 2 0 0 1 8.4 7h7.2a2 2 0 0 1 1.9 1.5L19 13" /><path d="M3 13h18v4a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><circle cx="7.5" cy="16.5" r="0.5" /><circle cx="16.5" cy="16.5" r="0.5" /></Icon>
);
export const IconShield = (p: IconProps) => (
  <Icon {...p}><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></Icon>
);
export const IconLibrary = (p: IconProps) => (
  <Icon {...p}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" /></Icon>
);
export const IconSettings = (p: IconProps) => (
  <Icon {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z" /></Icon>
);
export const IconSparkle = (p: IconProps) => (
  <Icon {...p}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" /></Icon>
);
export const IconPlus = (p: IconProps) => <Icon {...p}><path d="M12 5v14M5 12h14" /></Icon>;
export const IconTrash = (p: IconProps) => (
  <Icon {...p}><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /></Icon>
);
export const IconEdit = (p: IconProps) => (
  <Icon {...p}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></Icon>
);
export const IconChevronDown = (p: IconProps) => <Icon {...p}><path d="M6 9l6 6 6-6" /></Icon>;
export const IconChevronRight = (p: IconProps) => <Icon {...p}><path d="M9 6l6 6-6 6" /></Icon>;
export const IconX = (p: IconProps) => <Icon {...p}><path d="M18 6L6 18M6 6l12 12" /></Icon>;
export const IconCheck = (p: IconProps) => <Icon {...p}><path d="M20 6L9 17l-5-5" /></Icon>;
export const IconSend = (p: IconProps) => <Icon {...p}><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" /></Icon>;
export const IconDownload = (p: IconProps) => (
  <Icon {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M7 10l5 5 5-5" /><path d="M12 15V3" /></Icon>
);
export const IconArrowLeft = (p: IconProps) => <Icon {...p}><path d="M19 12H5M12 19l-7-7 7-7" /></Icon>;
export const IconWarning = (p: IconProps) => (
  <Icon {...p}><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></Icon>
);
export const IconCopy = (p: IconProps) => (
  <Icon {...p}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></Icon>
);
export const IconFile = (p: IconProps) => (
  <Icon {...p}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></Icon>
);
export const IconSearch = (p: IconProps) => (
  <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></Icon>
);

/* Canvas viewport controls. The two magnifiers deliberately reuse IconSearch's
   circle and handle geometry so the zoom pair reads as a family with the search
   icon rather than as a second, subtly different magnifier. */
export const IconZoomIn = (p: IconProps) => (
  <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /><path d="M11 8v6M8 11h6" /></Icon>
);
export const IconZoomOut = (p: IconProps) => (
  <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /><path d="M8 11h6" /></Icon>
);
/* Fit-to-content: four corner brackets, the standard "frame the contents" mark. */
export const IconFit = (p: IconProps) => (
  <Icon {...p}><path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4" /></Icon>
);
/* Auto-layout: three columns of differing height, echoing the layered layout it runs. */
export const IconLayout = (p: IconProps) => (
  <Icon {...p}><rect x="3" y="7" width="5" height="10" rx="1.5" /><rect x="10" y="4" width="5" height="16" rx="1.5" /><rect x="17" y="9" width="4" height="6" rx="1.5" /></Icon>
);
export const IconBrain = (p: IconProps) => (
  <Icon {...p}><path d="M12 5a3 3 0 0 0-5.9-.6A3 3 0 0 0 3.5 8a3 3 0 0 0 .3 5.9A3 3 0 0 0 7 18.5 3 3 0 0 0 12 16" /><path d="M12 5a3 3 0 0 1 5.9-.6A3 3 0 0 1 20.5 8a3 3 0 0 1-.3 5.9A3 3 0 0 1 17 18.5 3 3 0 0 1 12 16" /><path d="M12 8v8" /></Icon>
);
export const IconMenu = (p: IconProps) => <Icon {...p}><path d="M3 6h18M3 12h18M3 18h18" /></Icon>;
export const IconRefresh = (p: IconProps) => (
  <Icon {...p}><path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 3v6h-6" /></Icon>
);
export const IconFlow = (p: IconProps) => (
  <Icon {...p}><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8 8l8 8" /><path d="M15 18h3v-3" /></Icon>
);
export const IconBadgeCheck = (p: IconProps) => (
  <Icon {...p}><path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" /><path d="M9 12l2 2 4-4" /></Icon>
);

/** The oxTARA brand mark. Not part of the stroke icon set — it is a filled glyph. */
export function IconOxTaraMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label="oxTARA"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M4 3h16v9.5L12 21.5 4 12.5V3ZM6.2 4.4C7.2 5 8.4 6.2 9.2 7.8L10.8 6.8C9.4 5.6 8 4.8 6.2 4.4ZM17.8 4.4C16.8 5 15.6 6.2 14.8 7.8L13.2 6.8C14.6 5.6 16 4.8 17.8 4.4ZM7.8 9.2H16.2V11.4H13.3V16.3L12 17.6L10.7 16.3V11.4H7.8Z"
      />
    </svg>
  );
}
