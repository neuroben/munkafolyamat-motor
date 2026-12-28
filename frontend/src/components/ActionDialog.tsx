import { FC, ReactNode, RefObject, useId, useRef } from 'react'
import { useModalDialog } from '../hooks/useModalDialog'
import { useI18n } from '../i18n/useI18n'

interface ActionDialogProps {
  title: string
  /** Names the action itself, so the button is clear without reading the text. */
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  children: ReactNode
  confirmVariant?: 'primary' | 'danger'
  cancelLabel?: string
  confirmDisabled?: boolean
  /** Blocks both buttons and closing while the action is running. */
  isBusy?: boolean
  /** For dialogs with form fields; a plain question fits the narrow size. */
  isWide?: boolean
  role?: 'dialog' | 'alertdialog'
  /** Defaults to the cancel button. */
  initialFocusRef?: RefObject<HTMLElement | null>
}

/** Dialog with one action. It stays open after the action: the caller closes it. */
const ActionDialog: FC<ActionDialogProps> = ({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  children,
  confirmVariant = 'primary',
  cancelLabel,
  confirmDisabled = false,
  isBusy = false,
  isWide = false,
  role = 'dialog',
  initialFocusRef,
}) => {
  const { t } = useI18n()
  const id = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const { dialogRef, onKeyDown } = useModalDialog(() => {
    if (!isBusy) onClose()
  }, initialFocusRef ?? cancelRef)

  return (
    <>
      <div
        ref={dialogRef}
        className="modal d-block app-directory-modal-shell"
        tabIndex={-1}
        role={role}
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={role === 'alertdialog' ? `${id}-text` : undefined}
        onKeyDown={onKeyDown}
      >
        <div className={`modal-dialog app-dialog ${isWide ? '' : 'app-dialog--confirm'}`.trim()}>
          <div className="modal-content app-flow app-dialog__content">
            <div className="modal-header">
              <h2 id={`${id}-title`} className="modal-title h5">{title}</h2>
            </div>
            <div id={`${id}-text`} className="modal-body">{children}</div>
            <div className="modal-footer">
              <button ref={cancelRef} type="button" className="btn btn-outline-secondary" onClick={onClose} disabled={isBusy}>
                {cancelLabel ?? t('common.cancel')}
              </button>
              <button
                type="button"
                className={`btn btn-${confirmVariant}`}
                onClick={onConfirm}
                disabled={isBusy || confirmDisabled}
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="modal-backdrop fade show" />
    </>
  )
}

export default ActionDialog
