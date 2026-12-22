import { useEffect, useRef } from 'react'

type DialogContentRef = { current: HTMLElement | null }

const activeDialogStack: symbol[] = []

interface UseDialogAccessibilityOptions {
  open: boolean
  onClose: () => void
  contentRef: DialogContentRef
  lockBodyScroll?: boolean
}

/** Shared keyboard and focus behaviour for modal, drawer and bottom-sheet surfaces. */
export function useDialogAccessibility({
  open,
  onClose,
  contentRef,
  lockBodyScroll = true,
}: UseDialogAccessibilityOptions) {
  const onCloseRef = useRef(onClose)
  const dialogTokenRef = useRef(Symbol('dv-dialog'))

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const content = contentRef.current
    if (!content) return

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const previousOverflow = document.body.style.overflow
    const dialogToken = dialogTokenRef.current
    activeDialogStack.push(dialogToken)
    if (lockBodyScroll) document.body.style.overflow = 'hidden'

    const focusable = Array.from(content.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    )).filter((element) => (
      !element.hasAttribute('disabled')
      && element.getAttribute('aria-hidden') !== 'true'
      && element.tabIndex >= 0
      && !element.closest('[hidden]')
    ))
    const first = focusable[0]
    const last = focusable[focusable.length - 1]

    if (first) first.focus()
    else content.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeDialogStack[activeDialogStack.length - 1] !== dialogToken) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return

      if (!first || !last) {
        event.preventDefault()
        content.focus()
        return
      }

      if (!content.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      const stackIndex = activeDialogStack.lastIndexOf(dialogToken)
      if (stackIndex >= 0) activeDialogStack.splice(stackIndex, 1)
      if (lockBodyScroll) document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [open, contentRef, lockBodyScroll])
}
