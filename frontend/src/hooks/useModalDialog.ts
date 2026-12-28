import { KeyboardEvent, RefObject, useEffect, useRef, useState } from 'react'

/**
 * Keyboard and focus behaviour shared by the modal dialogs: focuses
 * `initialFocusRef`, keeps Tab inside, closes on Escape, blocks page scrolling,
 * and gives the focus back to the control that opened the dialog.
 */
export const useModalDialog = (onClose: () => void, initialFocusRef: RefObject<HTMLElement | null>) => {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => document.activeElement)

  useEffect(() => {
    document.body.classList.add('app-modal-open')
    initialFocusRef.current?.focus()

    return () => {
      document.body.classList.remove('app-modal-open')
      if (opener instanceof HTMLElement) {
        opener.focus()
      }
    }
  }, [initialFocusRef, opener])

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      onClose()
      return
    }

    const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
    )
    if (event.key !== 'Tab' || !controls?.length) {
      return
    }

    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return { dialogRef, onKeyDown }
}
