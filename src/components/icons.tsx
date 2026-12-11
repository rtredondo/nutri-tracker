// Inline Tabler icons (MIT, tabler.io/icons) — inlined to avoid adding a dependency.
import type { ReactNode } from 'react';

interface IconProps {
  className?: string;
  strokeWidth?: number;
}

function TablerSvg({ className, strokeWidth = 2, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function FlameIcon(props: IconProps) {
  return (
    <TablerSvg {...props}>
      <path d="M12 10.941c2.333 -3.308 .167 -7.823 -1 -8.941c0 3.395 -2.235 5.299 -3.667 6.706c-1.43 1.408 -2.333 3.621 -2.333 5.588c0 3.704 3.134 6.706 7 6.706s7 -3.002 7 -6.706c0 -1.712 -1.232 -4.403 -2.333 -5.588c-2.084 3.353 -3.257 3.353 -4.667 1.235" />
    </TablerSvg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <TablerSvg {...props}>
      <path d="M12 5l0 14" />
      <path d="M5 12l14 0" />
    </TablerSvg>
  );
}

export function AdjustmentsIcon(props: IconProps) {
  return (
    <TablerSvg {...props}>
      <path d="M12 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M4 6l8 0" />
      <path d="M16 6l4 0" />
      <path d="M6 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M4 12l2 0" />
      <path d="M10 12l10 0" />
      <path d="M15 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M4 18l11 0" />
      <path d="M19 18l1 0" />
    </TablerSvg>
  );
}

export function XIcon(props: IconProps) {
  return (
    <TablerSvg {...props}>
      <path d="M18 6l-12 12" />
      <path d="M6 6l12 12" />
    </TablerSvg>
  );
}
