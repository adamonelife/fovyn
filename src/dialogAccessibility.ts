/** Shared focus and background management for Fovyn's modal overlays.
 * Route history stays in the application shell; Android/web Back offers a
 * cancelable `fovyn:ui-back` event instead of changing data or routing here.
 */
export const UI_BACK_EVENT = 'fovyn:ui-back';
const focusableSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,[tabindex],summary,[contenteditable="true"]';

export function dialogFocusableElements(layer: HTMLElement): HTMLElement[] {
  return [...layer.querySelectorAll<HTMLElement>(focusableSelector)].filter(element =>
    element.tabIndex >= 0 &&
    !element.matches(':disabled') &&
    !element.closest('[aria-hidden="true"],[hidden],[inert]') &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden',
  );
}

/** Returns a focus destination only when the native Tab cycle should wrap. */
export function dialogTabDestination<T>(items: readonly T[], current: T | null, backwards: boolean): T | undefined {
  if (!items.length) return undefined;
  const index = current === null ? -1 : items.indexOf(current);
  if (index < 0 || (backwards ? index === 0 : index === items.length - 1)) {
    return backwards ? items[items.length - 1] : items[0];
  }
  return undefined;
}

const layers: HTMLElement[] = [];
const ownedInert = new Set<HTMLElement>();
let previousBodyOverflow: string | undefined;
const topLayer = () => layers.at(-1);

function refreshDialogBackground() {
  // Recompute from the top layer rather than layering inert attributes; this
  // preserves nested dialogs and restores exactly the attributes we own.
  for (const element of ownedInert) element.inert = false;
  ownedInert.clear();
  const top = topLayer();
  if (top) {
    for (let branch: HTMLElement | null = top; branch && branch !== document.body; branch = branch.parentElement) {
      for (const sibling of branch.parentElement?.children ?? []) {
        if (sibling !== branch && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          ownedInert.add(sibling);
        }
      }
    }
    if (previousBodyOverflow === undefined) previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  } else if (previousBodyOverflow !== undefined) {
    document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = undefined;
  }
}

type DialogOptions = { onClose: () => void; canClose: () => boolean; previousFocus: HTMLElement | null };

export function activateDialog(layer: HTMLElement, options: DialogOptions) {
  // React can mount a descendant layout effect before its parent. Keep the
  // most deeply nested dialog above any ancestor that is activated later.
  const firstDescendant = layers.findIndex(other => layer.contains(other));
  if (firstDescendant >= 0) layers.splice(firstDescendant, 0, layer);
  else layers.push(layer);
  refreshDialogBackground();
  const focusInside = (preferLast = false) => {
    const items = dialogFocusableElements(layer);
    const preferred = !preferLast && layer.querySelector<HTMLElement>('[data-dialog-initial-focus]');
    const destination = preferred && items.includes(preferred) ? preferred : preferLast ? items.at(-1) : items[0];
    (destination ?? layer).focus({ preventScroll: true });
  };
  if (topLayer() === layer && !layer.contains(document.activeElement)) focusInside();

  const back = (event: Event) => {
    if (topLayer() !== layer) return;
    // Consume Back even while saving, so the underlying page cannot navigate
    // away and accidentally discard a completed write's confirmation.
    event.preventDefault();
    if (options.canClose()) options.onClose();
  };
  const key = (event: KeyboardEvent) => {
    if (topLayer() !== layer || event.defaultPrevented) return;
    if (event.key === 'Escape') { back(event); return; }
    if (event.key !== 'Tab') return;
    const items = dialogFocusableElements(layer);
    const target = dialogTabDestination(items, document.activeElement as HTMLElement | null, event.shiftKey);
    if (target || !items.length) {
      event.preventDefault();
      (target ?? layer).focus({ preventScroll: true });
    }
  };
  const focus = (event: FocusEvent) => {
    if (topLayer() === layer && event.target instanceof Node && !layer.contains(event.target)) focusInside();
  };
  document.addEventListener('keydown', key);
  document.addEventListener('focusin', focus);
  // Capture at Window before ordinary route/overlay back handlers, regardless
  // of registration order. Underlying navigation sees defaultPrevented.
  window.addEventListener(UI_BACK_EVENT, back, true);

  return () => {
    const wasTop = topLayer() === layer;
    const index = layers.lastIndexOf(layer);
    if (index >= 0) layers.splice(index, 1);
    document.removeEventListener('keydown', key);
    document.removeEventListener('focusin', focus);
    window.removeEventListener(UI_BACK_EVENT, back, true);
    refreshDialogBackground();
    if (!wasTop) return;
    // On a view replacement/opened nested dialog, React may mount another
    // layer in the same commit. Never restore focus behind the new dialog.
    queueMicrotask(() => {
      if (layers.includes(layer)) return; // StrictMode reactivation.
      const top = topLayer();
      const previous = options.previousFocus;
      if (previous?.isConnected && !previous.closest('[inert]') && (!top || top.contains(previous))) previous.focus({ preventScroll: true });
      else if (top && !top.contains(document.activeElement)) (dialogFocusableElements(top)[0] ?? top).focus({ preventScroll: true });
    });
  };
}
