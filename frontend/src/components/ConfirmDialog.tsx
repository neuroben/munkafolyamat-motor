import { FC, ReactNode } from 'react'
import ActionDialog from './ActionDialog'

interface ConfirmDialogProps {
  title: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  children: ReactNode
}

/** Asks before an action that cannot be undone, and closes before running it. */
const ConfirmDialog: FC<ConfirmDialogProps> = ({ title, confirmLabel, onConfirm, onClose, children }) => (
  <ActionDialog
    role="alertdialog"
    title={title}
    confirmLabel={confirmLabel}
    confirmVariant="danger"
    onClose={onClose}
    onConfirm={() => {
      onClose()
      onConfirm()
    }}
  >
    {children}
  </ActionDialog>
)

export default ConfirmDialog
