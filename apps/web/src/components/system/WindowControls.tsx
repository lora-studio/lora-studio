import { cn } from "cn";

interface WindowControlsProps {
  isMaximized: boolean;
  isFocused: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

const CONTROL_BASE_CLASS =
  "inline-flex h-full w-11 shrink-0 cursor-pointer items-center justify-center rounded-none transition-colors outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export function WindowControls({
  isMaximized,
  isFocused,
  onMinimize,
  onToggleMaximize,
  onClose,
}: WindowControlsProps) {
  const toneClass = isFocused ? "text-muted-foreground" : "text-muted-foreground/55";

  return (
    <div data-tauri-drag-region="false" className="flex h-full shrink-0 items-stretch">
      <button
        type="button"
        aria-label="Minimize window"
        title="Minimize"
        onClick={onMinimize}
        className={cn(
          CONTROL_BASE_CLASS,
          toneClass,
          "hover:bg-muted/80 hover:text-foreground active:bg-muted",
        )}
      >
        <svg
          viewBox="0 0 10 10"
          className="size-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <path d="M1 5.5h8" />
        </svg>
      </button>

      <button
        type="button"
        aria-label={isMaximized ? "Restore window" : "Maximize window"}
        title={isMaximized ? "Restore" : "Maximize"}
        onClick={onToggleMaximize}
        className={cn(
          CONTROL_BASE_CLASS,
          toneClass,
          "hover:bg-muted/80 hover:text-foreground active:bg-muted",
        )}
      >
        <svg
          viewBox="0 0 10 10"
          className="size-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          {isMaximized ? (
            <>
              <rect x="1.5" y="3" width="5.5" height="5.5" rx="0.75" />
              <path d="M3.25 3V2.25A.75.75 0 0 1 4 1.5h3.75a.75.75 0 0 1 .75.75V6a.75.75 0 0 1-.75.75H7" />
            </>
          ) : (
            <rect x="1.5" y="1.5" width="7" height="7" rx="0.75" />
          )}
        </svg>
      </button>

      <button
        type="button"
        aria-label="Close window"
        title="Close"
        onClick={onClose}
        className={cn(
          CONTROL_BASE_CLASS,
          toneClass,
          "hover:bg-[#e81123] hover:text-white active:bg-[#c50f1f] active:text-white",
        )}
      >
        <svg
          viewBox="0 0 10 10"
          className="size-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
        </svg>
      </button>
    </div>
  );
}
