import { useEffect, useMemo, useRef, useState, type FC } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../i18n/useI18n'
import type { AppSelectOption } from './AppSelect'

interface AppMultiSelectProps {
  id?: string
  ariaLabel?: string
  value: string[]
  options: AppSelectOption[]
  onChange: (value: string[]) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  menuClassName?: string
}

const normalizeValues = (values: string[]): string[] =>
  Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)))

const AppMultiSelect: FC<AppMultiSelectProps> = ({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = '',
  disabled = false,
  className = '',
  menuClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false)
  const [query, setQuery] = useState<string>('')
  const [menuStyle, setMenuStyle] = useState<Record<string, string | number>>({})
  const rootRef = useRef<HTMLDivElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const { t } = useI18n()
  const normalizedValue = useMemo(() => normalizeValues(value), [value])
  const selectedOptions = useMemo(
    () => options.filter((option) => normalizedValue.includes(option.value)),
    [normalizedValue, options],
  )

  const filteredOptions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    if (!normalizedQuery) {
      return options
    }

    return options.filter((option) => {
      const searchableText = `${option.label} ${option.description ?? ''}`.toLowerCase()
      return searchableText.includes(normalizedQuery)
    })
  }, [options, query])

  const updateMenuPosition = () => {
    const triggerRect = rootRef.current?.getBoundingClientRect()
    if (!triggerRect) {
      return
    }

    const viewportPadding = 12
    const availableWidth = window.innerWidth - viewportPadding * 2
    const estimatedMenuHeight =
      menuRef.current?.offsetHeight
      ?? Math.min(window.innerHeight * 0.55, 360)
    const spaceBelow = window.innerHeight - triggerRect.bottom - viewportPadding
    const spaceAbove = triggerRect.top - viewportPadding
    const shouldOpenUpward = spaceBelow < Math.min(estimatedMenuHeight, 220) && spaceAbove > spaceBelow
    const nextWidth = Math.min(Math.max(triggerRect.width, 240), availableWidth)
    const nextLeft = Math.min(
      Math.max(triggerRect.left, viewportPadding),
      window.innerWidth - nextWidth - viewportPadding,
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

  const label = (() => {
    if (selectedOptions.length === 0) {
      return placeholder
    }

    if (selectedOptions.length <= 2) {
      return selectedOptions.map((option) => option.label).join(', ')
    }

    return `${selectedOptions[0]?.label ?? ''} +${selectedOptions.length - 1}`
  })()

  const toggleValue = (optionValue: string) => {
    const nextValues = normalizedValue.includes(optionValue)
      ? normalizedValue.filter((item) => item !== optionValue)
      : [...normalizedValue, optionValue]

    onChange(nextValues)
  }

  return (
    <div ref={rootRef} className={`dropdown app-select ${className}`.trim()}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        className={`btn app-select__trigger dropdown-toggle ${selectedOptions.length > 0 ? 'is-filled' : 'is-placeholder'} ${isOpen ? 'show' : ''}`}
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
          <span className="app-select__trigger-label">{label}</span>
          {selectedOptions.length > 0 && (
            <small className="app-select__trigger-description">
              {selectedOptions.length} kiválasztva
            </small>
          )}
        </span>
      </button>

      {isOpen && createPortal(
        <div
          ref={menuRef}
          className={`dropdown-menu show app-select__menu app-multi-select__menu ${menuClassName}`.trim()}
          style={menuStyle}
        >
          {options.length > 6 && (
            <div className="app-multi-select__search">
              <input
                type="text"
                className="form-control form-control-sm"
                value={query}
                placeholder={t('common.search')}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          )}

          <div className="app-multi-select__actions">
            <button
              type="button"
              className="btn btn-link btn-sm"
              onClick={() => onChange(options.filter((option) => !option.disabled).map((option) => option.value))}
            >
              {t('print.selectAll')}
            </button>
            <button
              type="button"
              className="btn btn-link btn-sm"
              onClick={() => onChange([])}
            >
              {t('print.clearSelection')}
            </button>
          </div>

          <div className="app-multi-select__options">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((option) => {
                const checked = normalizedValue.includes(option.value)

                return (
                  <label
                    key={option.value}
                    className={`dropdown-item app-multi-select__item ${checked ? 'active' : ''} ${option.disabled ? 'disabled' : ''}`}
                  >
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={checked}
                      disabled={option.disabled}
                      onChange={() => toggleValue(option.value)}
                    />
                    <span className="app-multi-select__copy">
                      <span className="app-multi-select__label">{option.label}</span>
                      {option.description && option.description !== option.label && (
                        <small className="app-multi-select__description">{option.description}</small>
                      )}
                    </span>
                  </label>
                )
              })
            ) : (
              <div className="app-multi-select__empty">{t('common.empty')}</div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

export default AppMultiSelect
