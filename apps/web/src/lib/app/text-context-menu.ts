const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

export interface EditableSnapshot {
  element: HTMLInputElement | HTMLTextAreaElement | HTMLElement;
  isPassword: boolean;
  readOnly: boolean;
  hasSelection: boolean;
  hasValue: boolean;
  selectionStart: number | null;
  selectionEnd: number | null;
  selectedText: string;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function formatShortcut(key: string): string {
  return isMacPlatform() ? `⌘${key}` : `Ctrl+${key}`;
}

export function toElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

export function isTextEditableElement(
  el: Element | null,
): el is HTMLInputElement | HTMLTextAreaElement | HTMLElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(el.type.toLowerCase());
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

export function findTextEditableTarget(
  target: EventTarget | null,
): HTMLInputElement | HTMLTextAreaElement | HTMLElement | null {
  const el = toElement(target);
  if (!el) return null;
  const candidate = el.closest("input, textarea, [contenteditable='true']");
  return isTextEditableElement(candidate) ? candidate : null;
}

export function findCodeContainer(target: EventTarget | null): HTMLElement | null {
  const el = toElement(target);
  if (!el) return null;
  const found = el.closest('[data-slot="code-block-content"], pre');
  return found instanceof HTMLElement ? found : null;
}

const INTERACTIVE_CONTEXT_TARGET_SELECTOR =
  "button, a, input, textarea, select, [contenteditable='true'], [role='button'], [role='menuitem'], [role='combobox']";

/**
 * Guard for background ContextMenuTrigger wrappers: prevents the background menu
 * from opening when right-clicking directly on buttons, inputs, or links, while
 * allowing nested item ContextMenuTriggers (e.g. ProjectCard) to handle their own menu.
 */
export function guardBackgroundContextMenu(event: {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
  preventDefault: () => void;
  stopPropagation: () => void;
}): void {
  const el = toElement(event.target);
  if (!el) return;
  const closestTrigger = el.closest('[data-slot="context-menu-trigger"]');
  if (closestTrigger && closestTrigger !== event.currentTarget) {
    return;
  }
  if (el.closest(INTERACTIVE_CONTEXT_TARGET_SELECTOR)) {
    event.preventDefault();
    event.stopPropagation();
  }
}

export function selectElementContents(element: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function readEditableSnapshot(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLElement,
): EditableSnapshot {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const isPassword = element instanceof HTMLInputElement && element.type === "password";
    const readOnly = element.readOnly || element.disabled;
    const hasValue = element.value.length > 0;
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;
    let selectedText = "";

    try {
      selectionStart = element.selectionStart;
      selectionEnd = element.selectionEnd;
      if (selectionStart !== null && selectionEnd !== null && selectionEnd > selectionStart) {
        selectedText = element.value.slice(selectionStart, selectionEnd);
      }
    } catch {
      // Some input types (e.g. number, email) throw InvalidStateError on selectionStart/End.
      selectedText = window.getSelection()?.toString() ?? "";
    }

    return {
      element,
      isPassword,
      readOnly,
      hasSelection: selectedText.length > 0,
      hasValue,
      selectionStart,
      selectionEnd,
      selectedText,
    };
  }

  const readOnly = element.getAttribute("aria-readonly") === "true";
  const textContent = element.textContent ?? "";
  const selectedText = window.getSelection()?.toString() ?? "";
  return {
    element,
    isPassword: false,
    readOnly,
    hasSelection: selectedText.length > 0,
    hasValue: textContent.length > 0,
    selectionStart: null,
    selectionEnd: null,
    selectedText,
  };
}

function restoreEditableFocusAndRange(snapshot: EditableSnapshot): void {
  const { element, selectionStart, selectionEnd } = snapshot;
  element.focus({ preventScroll: true });
  if (
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    selectionStart !== null &&
    selectionEnd !== null
  ) {
    try {
      element.setSelectionRange(selectionStart, selectionEnd);
    } catch {
      // Ignore input types that do not support setSelectionRange.
    }
  }
}

function setNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

function replaceSelectionFallback(
  element: HTMLInputElement | HTMLTextAreaElement,
  replacement: string,
  selectionStart: number | null,
  selectionEnd: number | null,
): void {
  const start = selectionStart ?? element.value.length;
  const end = selectionEnd ?? element.value.length;
  const nextValue = `${element.value.slice(0, start)}${replacement}${element.value.slice(end)}`;
  setNativeInputValue(element, nextValue);
  const nextCaret = start + replacement.length;
  try {
    element.setSelectionRange(nextCaret, nextCaret);
  } catch {
    // Ignore input types that do not support setSelectionRange.
  }
}

export async function executeCopy(text: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Silently ignore clipboard write errors (e.g. denied permission).
  }
}

export async function executeCut(snapshot: EditableSnapshot): Promise<void> {
  if (snapshot.isPassword || snapshot.readOnly || !snapshot.hasSelection) return;
  await executeCopy(snapshot.selectedText);
  restoreEditableFocusAndRange(snapshot);
  const deleted = document.execCommand("delete");
  if (
    !deleted &&
    (snapshot.element instanceof HTMLInputElement ||
      snapshot.element instanceof HTMLTextAreaElement)
  ) {
    replaceSelectionFallback(snapshot.element, "", snapshot.selectionStart, snapshot.selectionEnd);
  }
}

export async function executePaste(snapshot: EditableSnapshot): Promise<void> {
  if (snapshot.readOnly) return;
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return;
  }
  if (!text) return;

  restoreEditableFocusAndRange(snapshot);
  const inserted = document.execCommand("insertText", false, text);
  if (
    !inserted &&
    (snapshot.element instanceof HTMLInputElement ||
      snapshot.element instanceof HTMLTextAreaElement)
  ) {
    replaceSelectionFallback(
      snapshot.element,
      text,
      snapshot.selectionStart,
      snapshot.selectionEnd,
    );
  }
}

export function executeSelectAllEditable(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLElement,
): void {
  element.focus({ preventScroll: true });
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    element.select();
    return;
  }
  selectElementContents(element);
}
