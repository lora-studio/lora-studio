const OPEN_OVERLAY_SELECTOR = [
  '[data-open][data-slot="dropdown-menu-content"]',
  '[data-open][data-slot="select-content"]',
  '[data-open][data-slot="popover-content"]',
  '[data-open][data-slot="context-menu-content"]',
  '[data-open][data-slot="dialog-content"]',
  '[data-open][data-slot="alert-dialog-content"]',
].join(", ");

/**
 * Return true when any modal or floating popup menu/select/popover is currently open.
 */
export function hasOpenPopupOverlay(): boolean {
  return document.querySelector(OPEN_OVERLAY_SELECTOR) !== null;
}
