import { useEffect, useRef } from 'react'

type DialogContentRef = { current: HTMLElement | null }

interface ActiveDialog {
  token: symbol
  contentRef: DialogContentRef
  previousFocus: HTMLElement | null
  onClose: () => void
  lockBodyScroll: boolean
  branches: Set<HTMLElement>
}

interface RegisteredFocusBranch {
  owner: HTMLElement
  branch: HTMLElement
}

interface UseDialogAccessibilityOptions {
  open: boolean
  onClose: () => void
  contentRef: DialogContentRef
  lockBodyScroll?: boolean
}

const activeDialogStack: ActiveDialog[] = []
const registeredFocusBranches = new Set<RegisteredFocusBranch>()
let originalBodyOverflow: string | undefined

const focusableSelector = [
  'a[href]',
  'area[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'button',
  'iframe',
  'object',
  'embed',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function isInsideDialog(dialog: ActiveDialog, target: Node): boolean {
  if (dialog.contentRef.current?.contains(target)) return true
  return Array.from(dialog.branches).some((branch) => branch.contains(target))
}

function getFocusableElements(dialog: ActiveDialog): HTMLElement[] {
  const roots = [dialog.contentRef.current, ...dialog.branches].filter(
    (root): root is HTMLElement => Boolean(root),
  )
  const candidates = roots.flatMap((root) => (
    Array.from(root.querySelectorAll<HTMLElement>(focusableSelector))
  ))

  return Array.from(new Set(candidates)).filter((element) => {
    if (element.tabIndex < 0 || element.matches(':disabled')) return false

    let ancestor: HTMLElement | null = element
    while (ancestor && ancestor !== document.body) {
      if (
        ancestor.hidden
        || ancestor.hasAttribute('inert')
        || ancestor.getAttribute('aria-hidden') === 'true'
      ) return false

      const style = window.getComputedStyle(ancestor)
      if (
        style.display === 'none'
        || style.visibility === 'hidden'
        || style.visibility === 'collapse'
      ) return false

      ancestor = ancestor.parentElement
    }

    return true
  })
}

function focusInitialElement(dialog: ActiveDialog) {
  const content = dialog.contentRef.current
  if (!content) return
  const target = getFocusableElements(dialog)[0] ?? content
  target.focus({ preventScroll: true })
}

/**
 * Register a body portal as an accessible branch of the dialog that owns its
 * trigger. This keeps nested menus/popovers inside the parent dialog's focus
 * scope even though their DOM nodes live outside the dialog subtree.
 */
export function registerDialogFocusBranch(owner: HTMLElement, branch: HTMLElement): () => void {
  const registration = { owner, branch }
  registeredFocusBranches.add(registration)

  for (const dialog of activeDialogStack) {
    if (isInsideDialog(dialog, owner)) dialog.branches.add(branch)
  }

  return () => {
    registeredFocusBranches.delete(registration)
    for (const dialog of activeDialogStack) dialog.branches.delete(branch)
  }
}

function syncBodyScrollLock() {
  const shouldLock = activeDialogStack.some((dialog) => dialog.lockBodyScroll)

  if (shouldLock) {
    if (originalBodyOverflow === undefined) originalBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return
  }

  if (originalBodyOverflow !== undefined) {
    document.body.style.overflow = originalBodyOverflow
    originalBodyOverflow = undefined
  }
}

/** Shared keyboard, focus and scroll behaviour for modal, drawer and bottom-sheet surfaces. */
export function useDialogAccessibility({
  open,
  onClose,
  contentRef,
  lockBodyScroll = true,
}: UseDialogAccessibilityOptions) {
  const onCloseRef = useRef(onClose)
  const dialogTokenRef = useRef(Symbol('dv-dialog'))
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const content = contentRef.current
    if (!content) return

    const activeElement = document.activeElement
    const previousFocus = activeElement instanceof HTMLElement && activeElement !== document.body
      ? activeElement
      : null
    const entry: ActiveDialog = {
      token: dialogTokenRef.current,
      contentRef,
      previousFocus,
      onClose: () => onCloseRef.current(),
      lockBodyScroll,
      branches: new Set(),
    }

    for (const registration of registeredFocusBranches) {
      if (content.contains(registration.owner)) entry.branches.add(registration.branch)
    }

    activeDialogStack.push(entry)
    syncBodyScrollLock()
    focusInitialElement(entry)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeDialogStack[activeDialogStack.length - 1]?.token !== entry.token) return

      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        event.stopPropagation()
        entry.onClose()
        return
      }

      if (event.key !== 'Tab') return

      const currentContent = entry.contentRef.current
      if (!currentContent) return

      const focusable = getFocusableElements(entry)
      if (focusable.length === 0) {
        event.preventDefault()
        currentContent.focus({ preventScroll: true })
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      const focusIsInside = active instanceof Node && isInsideDialog(entry, active)

      if (!focusIsInside) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus({ preventScroll: true })
      } else if (event.shiftKey && (active === first || active === currentContent)) {
        event.preventDefault()
        last.focus({ preventScroll: true })
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      }
    }

    const handleFocusIn = (event: FocusEvent) => {
      if (activeDialogStack[activeDialogStack.length - 1]?.token !== entry.token) return
      if (!(event.target instanceof Node) || isInsideDialog(entry, event.target)) return
      focusInitialElement(entry)
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('focusin', handleFocusIn)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('focusin', handleFocusIn)

      const stackIndex = activeDialogStack.findIndex((dialog) => dialog.token === entry.token)
      const wasTopmost = stackIndex === activeDialogStack.length - 1
      if (stackIndex >= 0) activeDialogStack.splice(stackIndex, 1)

      syncBodyScrollLock()

      if (!wasTopmost) return

      const nextTopmost = activeDialogStack[activeDialogStack.length - 1]
      const canRestorePreviousFocus = previousFocus?.isConnected
        && (!nextTopmost || isInsideDialog(nextTopmost, previousFocus))

      if (canRestorePreviousFocus) {
        previousFocus.focus({ preventScroll: true })
      } else if (nextTopmost?.contentRef.current) {
        focusInitialElement(nextTopmost)
      }
    }
  }, [open, contentRef, lockBodyScroll])
}
