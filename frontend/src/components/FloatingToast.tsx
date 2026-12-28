import { FC, useCallback, useEffect, useState } from 'react'
import { useI18n } from '../i18n/useI18n'

export interface FloatingToastItem {
  id: string
  type: 'success' | 'error'
  message: string
}

interface FloatingToastProps {
  items: FloatingToastItem[]
  onClose: (id: string) => void
  autoHideMs?: number
}

interface FloatingToastEntryProps {
  item: FloatingToastItem
  onClose: (id: string) => void
  autoHideMs: number
}

const FloatingToastEntry: FC<FloatingToastEntryProps> = ({ item, onClose, autoHideMs }) => {
  const { t } = useI18n()
  const [isVisible, setIsVisible] = useState<boolean>(true)
  const [isClosing, setIsClosing] = useState<boolean>(false)

  const closeWithAnimation = useCallback((): void => {
    if (isClosing) {
      return
    }

    setIsClosing(true)
    setIsVisible(false)
    window.setTimeout(() => {
      onClose(item.id)
    }, 400)
  }, [isClosing, item.id, onClose])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      closeWithAnimation()
    }, autoHideMs)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [autoHideMs, closeWithAnimation])

  return (
    <div
      className={`toast align-items-center text-bg-${item.type === 'success' ? 'success' : 'danger'} border-0 fade ${isVisible ? 'show' : ''}`}
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      style={{ minWidth: '320px', display: 'block', animation: isVisible ? 'toast-slide-in 220ms ease-out' : 'none', transition: 'opacity 400ms ease, transform 400ms ease', transform: isVisible ? 'translateY(0)' : 'translateY(8px)' }}
    >
      <div className="d-flex">
        <div className="toast-body">{item.message}</div>
        <button
          type="button"
          className="btn-close btn-close-white me-2 m-auto"
          aria-label={t('common.close')}
          onClick={closeWithAnimation}
        ></button>
      </div>
    </div>
  )
}

const FloatingToast: FC<FloatingToastProps> = ({ items, onClose, autoHideMs = 5000 }) => {
  if (items.length === 0) {
    return null
  }

  return (
    <div className="toast-container position-fixed bottom-0 end-0 p-3" style={{ zIndex: 1080 }}>
      <div className="d-flex flex-column gap-2 align-items-end">
        {items.map((item) => (
          <FloatingToastEntry key={item.id} item={item} onClose={onClose} autoHideMs={autoHideMs} />
        ))}
      </div>
    </div>
  )
}

export default FloatingToast
