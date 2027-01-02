import { useEffect, useRef } from "react";

/**
 * Keeps keyboard focus inside a genuinely modal onboarding surface.
 * The caller owns the visual dialog and its close/persist semantics.
 */
export function useModalFocusTrap<T extends HTMLElement>(
  open: boolean,
  onEscape: () => void,
) {
  const dialogRef = useRef<T>(null);
  const onEscapeRef = useRef(onEscape);

  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const focusableSelector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
      "[contenteditable='true']",
    ].join(",");

    const getFocusable = () => Array.from(
      dialog.querySelectorAll<HTMLElement>(focusableSelector),
    ).filter((element) => {
      const style = window.getComputedStyle(element);
      return element.getClientRects().length > 0
        && style.display !== "none"
        && style.visibility !== "hidden"
        && element.getAttribute("aria-hidden") !== "true"
        && !element.closest("[hidden]");
    });

    const first = getFocusable()[0];
    (first || dialog).focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onEscapeRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const firstFocusable = focusable[0];
      const lastFocusable = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === firstFocusable || !dialog.contains(active))) {
        event.preventDefault();
        lastFocusable.focus();
      } else if (!event.shiftKey && (active === lastFocusable || !dialog.contains(active))) {
        event.preventDefault();
        firstFocusable.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
        return;
      }

      // The opener can be intentionally unmounted while moving between
      // onboarding layers. Return focus to the workspace shell in that case.
      const fallback = document.querySelector<HTMLElement>(
        '[data-testid="workspace-switcher-trigger"], main h1, main [role="heading"]',
      );
      if (fallback?.isConnected) {
        const needsTemporaryTabStop = !fallback.matches(
          'a[href],button,input,select,textarea,[tabindex]',
        );
        if (needsTemporaryTabStop) fallback.setAttribute("tabindex", "-1");
        fallback.focus({ preventScroll: true });
        if (needsTemporaryTabStop) fallback.removeAttribute("tabindex");
      }
    };
  }, [open]);

  return dialogRef;
}
