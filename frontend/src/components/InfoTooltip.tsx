import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FC } from 'react'
import { createPortal } from 'react-dom'

interface InfoTooltipProps {
  text: string
  label?: string
  className?: string
}

const BUBBLE_MAX_WIDTH = 320
const GAP = 8
const EDGE = 8

interface BubbleCoords {
  top: number
  left: number
  arrowLeft: number
  below: boolean
}

/**
 * Hover/focus info bubble positioned with JS and clamped to the viewport.
 * The previous pure-CSS version (centered ::before bubble) overflowed and
 * got clipped whenever the icon sat close to a viewport edge.
 */
const InfoTooltip: FC<InfoTooltipProps> = ({ text, label, className = '' }) => {
  const [visible, setVisible] = useState(false)
  const [coords, setCoords] = useState<BubbleCoords | null>(null)
  const iconRef = useRef<HTMLSpanElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const bubbleId = useId()

  const show = useCallback((): void => setVisible(true), [])
  const hide = useCallback((): void => {
    setVisible(false)
    setCoords(null)
  }, [])

  useLayoutEffect(() => {
    if (!visible) {
      return
    }

    const icon = iconRef.current
    const bubble = bubbleRef.current
    if (!icon || !bubble) {
      return
    }

    const rect = icon.getBoundingClientRect()
    const width = Math.min(bubble.offsetWidth, BUBBLE_MAX_WIDTH)
    const height = bubble.offsetHeight
    const iconCenterX = rect.left + rect.width / 2
    const left = Math.min(
      Math.max(iconCenterX - width / 2, EDGE),
      Math.max(EDGE, window.innerWidth - width - EDGE),
    )
    const aboveTop = rect.top - height - GAP
    const below = aboveTop < EDGE
    const top = below ? rect.bottom + GAP : aboveTop

    setCoords({
      top: Math.max(EDGE, top),
      left,
      arrowLeft: Math.min(Math.max(iconCenterX - left, 12), Math.max(12, width - 12)),
      below,
    })
  }, [visible, text])

  useEffect(() => {
    if (!visible) {
      return
    }

    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [visible, hide])

  return (
    <>
      <span
        ref={iconRef}
        className={`app-template-list__tooltip-icon ${className}`.trim()}
        aria-label={label ?? text}
        aria-describedby={visible ? bubbleId : undefined}
        tabIndex={0}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        <svg
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="app-template-list__tooltip-icon-svg"
        >
          <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M8 7.1V10.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <circle cx="8" cy="5.1" r="0.9" fill="currentColor" />
        </svg>
      </span>
      {visible && createPortal(
        <div
          ref={bubbleRef}
          id={bubbleId}
          role="tooltip"
          className="app-info-tooltip-bubble"
          style={coords ? { top: coords.top, left: coords.left } : { top: 0, left: 0, visibility: 'hidden' }}
        >
          {text}
          {coords && (
            <span
              aria-hidden="true"
              className={`app-info-tooltip-arrow ${coords.below ? 'app-info-tooltip-arrow--top' : 'app-info-tooltip-arrow--bottom'}`}
              style={{ left: coords.arrowLeft }}
            />
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

export default InfoTooltip
