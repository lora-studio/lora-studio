import type { ReactNode } from "react";

interface SkeletonRegionProps {
  /** Screen-reader announcement describing what is loading. */
  label: string;
  className?: string;
  children: ReactNode;
}

/**
 * Accessible wrapper for layout-matched skeleton placeholders.
 * Marks the region busy and announces loading once via a live status node.
 */
export function SkeletonRegion({ label, className, children }: SkeletonRegionProps) {
  return (
    <div aria-busy="true" className={className}>
      <span className="sr-only" role="status">
        {label}
      </span>
      {children}
    </div>
  );
}
