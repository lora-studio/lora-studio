import { cn } from "cn";
import { ClipboardPaste, Copy, Scissors, TextSelect } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  type EditableSnapshot,
  executeCopy,
  executeCut,
  executePaste,
  executeSelectAllEditable,
  findCodeContainer,
  findTextEditableTarget,
  formatShortcut,
  readEditableSnapshot,
  selectElementContents,
  toElement,
} from "@/lib/app/text-context-menu";
import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";

type MenuState =
  | {
      kind: "editable";
      x: number;
      y: number;
      snapshot: EditableSnapshot;
    }
  | {
      kind: "selection";
      x: number;
      y: number;
      selectedText: string;
      codeContainer: HTMLElement | null;
    };

interface MenuActionItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: ComponentType<{ className?: string }>;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void | Promise<void>;
}

const VIEWPORT_PADDING = 8;

function buildMenuItems(menu: MenuState | null): MenuActionItem[] {
  if (!menu) return [];
  if (menu.kind === "editable") {
    const { snapshot } = menu;
    return [
      {
        id: "cut",
        label: "Cut",
        shortcut: formatShortcut("X"),
        icon: Scissors,
        disabled: snapshot.isPassword || snapshot.readOnly || !snapshot.hasSelection,
        onSelect: () => executeCut(snapshot),
      },
      {
        id: "copy",
        label: "Copy",
        shortcut: formatShortcut("C"),
        icon: Copy,
        disabled: snapshot.isPassword || !snapshot.hasSelection,
        onSelect: () => executeCopy(snapshot.selectedText),
      },
      {
        id: "paste",
        label: "Paste",
        shortcut: formatShortcut("V"),
        icon: ClipboardPaste,
        disabled: snapshot.readOnly,
        onSelect: () => executePaste(snapshot),
      },
      {
        id: "select-all",
        label: "Select All",
        shortcut: formatShortcut("A"),
        icon: TextSelect,
        disabled: !snapshot.hasValue,
        separatorBefore: true,
        onSelect: () => executeSelectAllEditable(snapshot.element),
      },
    ];
  }

  const selectionItems: MenuActionItem[] = [
    {
      id: "copy",
      label: "Copy",
      shortcut: formatShortcut("C"),
      icon: Copy,
      disabled: menu.selectedText.length === 0,
      onSelect: () => executeCopy(menu.selectedText),
    },
  ];
  if (menu.codeContainer) {
    const target = menu.codeContainer;
    selectionItems.push({
      id: "select-all",
      label: "Select All",
      shortcut: formatShortcut("A"),
      icon: TextSelect,
      separatorBefore: true,
      onSelect: () => selectElementContents(target),
    });
  }
  return selectionItems;
}

export function TextContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const closeMenu = useCallback(() => {
    setMenu(null);
    setPosition(null);
  }, []);

  const openMenu = useCallback((nextMenu: MenuState) => {
    const nextItems = buildMenuItems(nextMenu);
    const firstEnabled = nextItems.findIndex((item) => !item.disabled);
    setPosition(null);
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0);
    setMenu(nextMenu);
  }, []);

  // Capture phase: editable fields always win over any enclosing ContextMenuTrigger.
  useEffect(() => {
    const tauri = isTauriRuntime();

    const onContextMenuCapture = (e: MouseEvent) => {
      const editable = findTextEditableTarget(e.target);
      if (!editable) return;

      if (tauri) {
        e.preventDefault();
        e.stopPropagation();
        const snapshot = readEditableSnapshot(editable);
        openMenu({
          kind: "editable",
          x: e.clientX,
          y: e.clientY,
          snapshot,
        });
        return;
      }

      // In headless web browser mode, keep native input menu (e.g. HTTP clipboard paste)
      // while stopping enclosing custom ContextMenuTriggers from hijacking the input.
      const el = toElement(e.target);
      if (el?.closest('[data-slot="context-menu-trigger"]')) {
        e.stopPropagation();
      }
    };

    const onContextMenuBubble = (e: MouseEvent) => {
      if (e.defaultPrevented) return;

      const selectedText = window.getSelection()?.toString() ?? "";
      const codeContainer = findCodeContainer(e.target);
      if (selectedText.length > 0 || codeContainer) {
        e.preventDefault();
        openMenu({
          kind: "selection",
          x: e.clientX,
          y: e.clientY,
          selectedText,
          codeContainer,
        });
        return;
      }

      // Suppress native browser menu on empty non-editable chrome.
      e.preventDefault();
    };

    document.addEventListener("contextmenu", onContextMenuCapture, true);
    window.addEventListener("contextmenu", onContextMenuBubble);
    return () => {
      document.removeEventListener("contextmenu", onContextMenuCapture, true);
      window.removeEventListener("contextmenu", onContextMenuBubble);
    };
  }, [openMenu]);

  const items = useMemo(() => buildMenuItems(menu), [menu]);

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - rect.width - VIEWPORT_PADDING);
    const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - rect.height - VIEWPORT_PADDING);
    setPosition({
      left: Math.min(Math.max(VIEWPORT_PADDING, menu.x), maxLeft),
      top: Math.min(Math.max(VIEWPORT_PADDING, menu.y), maxTop),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    // Focus the menu container on open without stealing text selection.
    menuRef.current?.focus({ preventScroll: true });

    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      closeMenu();
    };
    const onScroll = () => closeMenu();
    const onBlur = () => closeMenu();
    const onResize = () => closeMenu();

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
    };
  }, [menu, closeMenu]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabledIndices = items
      .map((item, idx) => (item.disabled ? -1 : idx))
      .filter((i) => i >= 0);

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      const targetEl = menu?.kind === "editable" ? menu.snapshot.element : null;
      closeMenu();
      targetEl?.focus({ preventScroll: true });
      return;
    }

    if (enabledIndices.length === 0) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const pos = enabledIndices.indexOf(activeIndex);
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const next =
        pos === -1
          ? enabledIndices[0]
          : enabledIndices[(pos + delta + enabledIndices.length) % enabledIndices.length];
      setActiveIndex(next);
      itemRefs.current[next]?.focus({ preventScroll: true });
      return;
    }

    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      const next = e.key === "Home" ? enabledIndices[0] : enabledIndices[enabledIndices.length - 1];
      setActiveIndex(next);
      itemRefs.current[next]?.focus({ preventScroll: true });
      return;
    }

    if (e.key === "Enter" || e.key === " ") {
      const active = items[activeIndex];
      if (active && !active.disabled) {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        void active.onSelect();
      }
    }
  };

  if (!menu) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Text actions"
      tabIndex={-1}
      data-slot="text-context-menu"
      onMouseDown={(e) => {
        // Keep input focus and text selection intact until click action executes.
        e.preventDefault();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={handleKeyDown}
      style={{
        left: position ? position.left : menu.x,
        top: position ? position.top : menu.y,
        visibility: position ? "visible" : "hidden",
      }}
      className="fixed z-50 min-w-44 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
    >
      {items.map((item, idx) => {
        const Icon = item.icon;
        return (
          <div key={item.id}>
            {item.separatorBefore && <div role="separator" className="-mx-1 my-1 h-px bg-border" />}
            <button
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              tabIndex={-1}
              onPointerEnter={() => {
                if (!item.disabled) setActiveIndex(idx);
              }}
              onClick={() => {
                closeMenu();
                void item.onSelect();
              }}
              className={cn(
                "relative flex w-full cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm outline-hidden select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                activeIndex === idx && !item.disabled && "bg-accent text-accent-foreground",
              )}
            >
              <Icon className="text-muted-foreground" />
              <span>{item.label}</span>
              {item.shortcut && (
                <span
                  className={cn(
                    "ml-auto text-xs tracking-widest text-muted-foreground",
                    activeIndex === idx && !item.disabled && "text-accent-foreground",
                  )}
                >
                  {item.shortcut}
                </span>
              )}
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
