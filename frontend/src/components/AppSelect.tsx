import { useEffect, useMemo, useRef, useState, type FC, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface AppSelectOption {
  value: string
  label: string
  description?: string
  /** Decoration in front of the label. */
  icon?: ReactNode
  disabled?: boolean
}

interface AppSelectProps {
  id?: string
  ariaLabel?: string
  value: string
  options: AppSelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  placeholderIcon?: ReactNode
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  menuClassName?: string
}

const AppSelect: FC<AppSelectProps> = ({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = '',
  placeholderIcon,
  disabled = false,
  size = 'md',
  className = '',
  menuClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [menuStyle, setMenuStyle] = useState<Record<string, string | number>>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const selectedOption = useMemo(
    () => options.find((option) => option.value === value) ?? null,
    [options, value]
  )

  const updateMenuPosition = () => {
    const triggerRect = rootRef.current?.getBoundingClientRect()
    if (!triggerRect) {
      return
    }

    const viewportPadding = 12
    const availableWidth = window.innerWidth - viewportPadding * 2
    const estimatedMenuHeight =
      menuRef.current?.offsetHeight
      ?? Math.min(window.innerHeight * 0.55, 320)
    const spaceBelow = window.innerHeight - triggerRect.bottom - viewportPadding
    const spaceAbove = triggerRect.top - viewportPadding
    const shouldOpenUpward = spaceBelow < Math.min(estimatedMenuHeight, 220) && spaceAbove > spaceBelow
    const nextWidth = Math.min(triggerRect.width, availableWidth)
    const nextLeft = Math.min(
      Math.max(triggerRect.left, viewportPadding),
      window.innerWidth - nextWidth - viewportPadding
    )
    const nextTop = shouldOpenUpward
      ? Math.max(viewportPadding, triggerRect.top - estimatedMenuHeight - 6)
      : Math.min(triggerRect.bottom + 6, window.innerHeight - estimatedMenuHeight - viewportPadding)

    setMenuStyle({
      position: 'fixed',
      top: nextTop,
      left: nextLeft,
      width: nextWidth,
      maxWidth: availableWidth,
      zIndex: 2500,
    })
  }

  useEffect(() => {
    if (!isOpen) {
      return
    }
    const frameId = requestAnimationFrame(() => {
      updateMenuPosition()
      // A long list opens at the chosen item.
      const menu = menuRef.current
      const chosen = menu?.querySelector<HTMLElement>('.active')
      if (menu && chosen) {
        menu.scrollTop = chosen.offsetTop - (menu.clientHeight - chosen.offsetHeight) / 2
      }
    })

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setIsOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)
    window.addEventListener('resize', updateMenuPosition)
    window.addEventListener('scroll', updateMenuPosition, true)

    return () => {
      cancelAnimationFrame(frameId)
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener('resize', updateMenuPosition)
      window.removeEventListener('scroll', updateMenuPosition, true)
    }
  }, [isOpen])

  // The menu is rendered at the end of the body, so Tab alone cannot reach it
  // from a dialog. React still bubbles its key events through this component.
  const handleKeyDown = (event: ReactKeyboardEvent): void => {
    if (!isOpen) {
      return
    }

    if (event.key === 'Escape' || event.key === 'Tab') {
      setIsOpen(false)
      triggerRef.current?.focus()
      // Escape closes the menu only, not the dialog around it.
      if (event.key === 'Escape') event.stopPropagation()
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      const current = items.findIndex((item) => item === document.activeElement)
      const start = current === -1 ? items.findIndex((item) => item.classList.contains('active')) : current
      const next = current === -1 ? Math.max(start, 0) : start + (event.key === 'ArrowDown' ? 1 : -1)
      items[Math.min(Math.max(next, 0), items.length - 1)]?.focus()
    }
  }

  return (
    <div
      ref={rootRef}
      onKeyDown={handleKeyDown}
      className={`dropdown app-select ${size === 'sm' ? 'app-select--sm' : ''} ${className}`.trim()}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        className={`btn app-select__trigger dropdown-toggle ${isOpen ? 'show' : ''} ${selectedOption ? 'is-filled' : 'is-placeholder'}`}
        disabled={disabled}
        onClick={() => {
          if (disabled) {
            return
          }

          setIsOpen((prev) => {
            const nextValue = !prev
            if (nextValue) {
              requestAnimationFrame(() => updateMenuPosition())
            }
            return nextValue
          })
        }}
      >
        <span className="app-select__trigger-copy">
          <span className="app-select__trigger-label">
            {selectedOption ? selectedOption.icon : placeholderIcon}
            {selectedOption?.label || placeholder}
          </span>
          {selectedOption?.description && (
            <small className="app-select__trigger-description">{selectedOption.description}</small>
          )}
        </span>
      </button>

      {isOpen && createPortal(
        <div
          ref={menuRef}
          className={`dropdown-menu show app-select__menu ${menuClassName}`.trim()}
          style={menuStyle}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`dropdown-item app-select__item ${option.value === value ? 'active' : ''}`}
              disabled={option.disabled}
              onClick={() => {
                if (option.disabled) {
                  return
                }

                onChange(option.value)
                setIsOpen(false)
                triggerRef.current?.focus()
              }}
            >
              <span className="app-select__item-copy">
                <span className="app-select__item-label">{option.icon}{option.label}</span>
                {option.description && option.description !== option.label && (
                  <small className="app-select__item-description">{option.description}</small>
                )}
              </span>
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  )
}

export default AppSelect
