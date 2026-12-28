import { useEffect, useId, useRef, useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import './DateRangePicker.css'

interface Props {
  from: string
  to: string
  initiallyOpen?: boolean
  onChange: (from: string, to: string) => void
}

const dateKey = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const parseDay = (value: string): Date => new Date(`${value}T12:00:00`)

/** One range selection: the first click anchors the range, the second commits both dates. */
export default function DateRangePicker({ from, to, initiallyOpen = false, onChange }: Props) {
  const { locale, t } = useI18n()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(initiallyOpen)
  const [start, setStart] = useState('')
  const [hover, setHover] = useState('')
  const [today] = useState(() => dateKey(new Date()))
  const [month, setMonth] = useState(() => {
    const date = parseDay(from && from <= today ? from : today)
    return new Date(date.getFullYear(), date.getMonth(), 1, 12)
  })
  const format = (value: string) => parseDay(value).toLocaleDateString(locale === 'hu' ? 'hu-HU' : 'en-GB')
  const label = from && to ? `${format(from)} – ${format(to)}` : t('tasks.filterDatePresetCustom')
  const monthOffset = (offset: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1, 12)
    if (dateKey(next) <= today) setMonth(next)
  }

  useEffect(() => {
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- synchronize externally selected presets and cleared ranges with the calendar draft
    setOpen(initiallyOpen)
    setStart('')
    setHover('')
  }, [from, to, initiallyOpen])

  useEffect(() => {
    if (!open) return
    const dismiss = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false)
        setStart('')
        setHover('')
      }
    }
    document.addEventListener('mousedown', dismiss)
    return () => document.removeEventListener('mousedown', dismiss)
  }, [open])

  const select = (day: string) => {
    if (day > today) return
    if (!start) {
      setStart(day)
      setHover('')
      return
    }
    onChange(day < start ? day : start, day < start ? start : day)
    setStart('')
    setHover('')
    setOpen(false)
    trigger.current?.focus()
  }

  const firstWeekday = (month.getDay() + 6) % 7
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const rangeFrom = start ? (hover && hover < start ? hover : start) : from
  const rangeTo = start ? (hover && hover > start ? hover : start) : to

  return <div className="date-range" ref={root} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      setStart('')
      setHover('')
      trigger.current?.focus()
    }
  }}>
    <label htmlFor={`${id}-trigger`}>{t('tasks.filterDatePresetCustom')}</label>
    <button id={`${id}-trigger`} type="button" ref={trigger} className="date-range__trigger" aria-label={t('tasks.rangeSelection')}
      aria-expanded={open} aria-controls={`${id}-calendar`} onClick={() => { setOpen(!open); setStart(''); setHover('') }}>
      <span>{label}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <div id={`${id}-calendar`} className="date-range__calendar" role="region" aria-label={t('tasks.rangeCalendar')}>
      <div className="date-range__navigation">
        <button type="button" aria-label={t('tasks.previousMonth')} onClick={() => monthOffset(-1)}>‹</button>
        <span aria-live="polite">{month.toLocaleDateString(locale === 'hu' ? 'hu-HU' : 'en-GB', { month: 'long', year: 'numeric' })}</span>
        <button type="button" aria-label={t('tasks.nextMonth')}
          disabled={dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12)) > today}
          onClick={() => monthOffset(1)}>›</button>
      </div>
      <div className="date-range__weekdays" aria-hidden="true">{Array.from({ length: 7 }, (_, i) =>
        <span key={i}>{new Date(2026, 0, 5 + i).toLocaleDateString(locale === 'hu' ? 'hu-HU' : 'en-GB', { weekday: 'short' })}</span>)}</div>
      <div className="date-range__days" role="group" aria-label={t('tasks.rangeCalendar')}>
        {Array.from({ length: firstWeekday }, (_, i) => <span key={`blank-${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i + 1, 12)
          const day = dateKey(date)
          const endpoint = day === rangeFrom || day === rangeTo
          const inside = !!rangeFrom && !!rangeTo && day >= rangeFrom && day <= rangeTo
          return <button type="button" key={day} data-day={day} className={`${inside ? 'is-in-range' : ''} ${endpoint ? 'is-endpoint' : ''}`}
            aria-label={date.toLocaleDateString(locale === 'hu' ? 'hu-HU' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' })}
            disabled={day > today} aria-pressed={inside} aria-current={day === today ? 'date' : undefined}
            onClick={() => select(day)} onMouseEnter={() => { if (start && day <= today) setHover(day) }}
            onFocus={() => { if (start) setHover(day) }} onKeyDown={(event) => {
              const offset = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1
                : event.key === 'ArrowUp' ? -7 : event.key === 'ArrowDown' ? 7 : 0
              if (!offset) return
              event.preventDefault()
              const next = new Date(date)
              next.setDate(next.getDate() + offset)
              if (dateKey(next) > today) return
              setMonth(new Date(next.getFullYear(), next.getMonth(), 1, 12))
              requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>(`[data-day="${dateKey(next)}"]`)?.focus())
            }}>{i + 1}</button>
        })}
      </div>
      <p className="date-range__hint" aria-live="polite">{t(start ? 'tasks.selectRangeEnd' : 'tasks.selectRangeStart')}</p>
    </div>}
  </div>
}
