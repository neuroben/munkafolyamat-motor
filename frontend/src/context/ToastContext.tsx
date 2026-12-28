import { createContext, ReactNode, useCallback, useContext, useState } from 'react'
import FloatingToast, { FloatingToastItem } from '../components/FloatingToast'

interface ToastContextType {
  addToast: (type: 'success' | 'error', message: string) => void
}

const ToastContext = createContext<ToastContextType | undefined>(undefined)

interface ToastProviderProps {
  children: ReactNode
}

export const ToastProvider = ({ children }: ToastProviderProps) => {
  const [items, setItems] = useState<FloatingToastItem[]>([])

  const addToast = useCallback((type: 'success' | 'error', message: string): void => {
    setItems((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        type,
        message
      }
    ])
  }, [])

  const removeToast = useCallback((id: string): void => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <FloatingToast items={items} onClose={removeToast} />
    </ToastContext.Provider>
  )
}

// oxlint-disable-next-line react-refresh/only-export-components
export const useToast = (): ToastContextType => {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within ToastProvider')
  }

  return context
}
