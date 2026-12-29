import type { MouseEvent } from "react";
import type { WindowResizeDirection } from "@/lib/runtime/window-chrome";

interface WindowResizeHandlesProps {
  enabled: boolean;
  onStartResize: (direction: WindowResizeDirection) => void;
}

const HANDLES: readonly { direction: WindowResizeDirection; className: string }[] = [
  { direction: "North", className: "inset-x-2 top-0 h-[3px] cursor-ns-resize" },
  { direction: "South", className: "inset-x-2 bottom-0 h-[4px] cursor-ns-resize" },
  { direction: "West", className: "inset-y-2 left-0 w-[4px] cursor-ew-resize" },
  { direction: "East", className: "inset-y-2 right-0 w-[4px] cursor-ew-resize" },
  { direction: "NorthWest", className: "top-0 left-0 size-2 cursor-nwse-resize" },
  { direction: "NorthEast", className: "top-0 right-0 size-2 cursor-nesw-resize" },
  { direction: "SouthWest", className: "bottom-0 left-0 size-2 cursor-nesw-resize" },
  { direction: "SouthEast", className: "right-0 bottom-0 size-2 cursor-nwse-resize" },
];

export function WindowResizeHandles({ enabled, onStartResize }: WindowResizeHandlesProps) {
  if (!enabled) return null;

  const handleMouseDown = (direction: WindowResizeDirection) => (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    onStartResize(direction);
  };

  return (
    <>
      {HANDLES.map(({ direction, className }) => (
        <div
          key={direction}
          aria-hidden="true"
          data-tauri-drag-region="false"
          onMouseDown={handleMouseDown(direction)}
          className={`fixed z-[60] select-none ${className}`}
        />
      ))}
    </>
  );
}
