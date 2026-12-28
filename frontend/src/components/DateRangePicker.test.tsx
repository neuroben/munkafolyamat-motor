// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/renderWithRouter'
import DateRangePicker from './DateRangePicker'

const setup = (from = '2026-12-20', to = '2026-12-22') => {
  const change = vi.fn()
  renderWithRouter([{ path: '/', element: <DateRangePicker from={from} to={to} onChange={change} /> }])
  fireEvent.click(screen.getByRole('button', { name: 'tasks.rangeSelection' }))
  const day = (value: string) => document.querySelector<HTMLButtonElement>(`[data-day="${value}"]`)!
  return { change, day }
}

describe('linked date range selection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2028, 2, 15, 12))
  })

  afterEach(() => vi.useRealTimers())

  it.each([
    ['2026-12-10', '2026-12-15', '2026-12-10', '2026-12-15'],
    ['2026-12-15', '2026-12-10', '2026-12-10', '2026-12-15'],
    ['2026-12-10', '2026-12-10', '2026-12-10', '2026-12-10'],
  ])('commits %s through %s together', (first, last, from, to) => {
    const { change, day } = setup()
    fireEvent.click(day(first))
    expect(change).not.toHaveBeenCalled()
    fireEvent.mouseEnter(day(last))
    expect(day('2026-12-12')).toHaveAttribute('aria-pressed', from === to ? 'false' : 'true')
    fireEvent.click(day(last))
    expect(change).toHaveBeenCalledExactlyOnceWith(from, to)
    expect(screen.getByRole('button', { name: 'tasks.rangeSelection' })).toHaveFocus()
  })

  it('selects across month and year boundaries', () => {
    const { change, day } = setup()
    fireEvent.click(day('2026-12-30'))
    fireEvent.click(screen.getByRole('button', { name: 'tasks.nextMonth' }))
    fireEvent.click(day('2027-01-03'))
    expect(change).toHaveBeenCalledExactlyOnceWith('2026-12-30', '2027-01-03')
  })

  it('renders leap day and discards an unfinished range on Escape', () => {
    const { change, day } = setup('2028-02-01', '2028-02-03')
    expect(day('2028-02-29')).toBeInTheDocument()
    fireEvent.click(day('2028-02-29'))
    fireEvent.keyDown(day('2028-02-29'), { key: 'Escape' })
    expect(change).not.toHaveBeenCalled()
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'tasks.rangeSelection' })).toHaveFocus()
  })

  it('moves keyboard focus across month boundaries', async () => {
    const { day } = setup()
    day('2026-12-31').focus()
    fireEvent.keyDown(day('2026-12-31'), { key: 'ArrowRight' })
    await waitFor(() => expect(day('2027-01-01')).toHaveFocus())
    fireEvent.keyDown(day('2027-01-01'), { key: 'ArrowLeft' })
    await waitFor(() => expect(day('2026-12-31')).toHaveFocus())
  })

  it('disables future days while allowing a range ending today', () => {
    const { change, day } = setup('2028-03-01', '2028-03-02')
    fireEvent.click(day('2028-03-14'))
    expect(day('2028-03-16')).toBeDisabled()
    fireEvent.mouseEnter(day('2028-03-16'))
    expect(day('2028-03-15')).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(day('2028-03-16'))
    expect(change).not.toHaveBeenCalled()
    expect(day('2028-03-15')).toBeEnabled()
    fireEvent.click(day('2028-03-15'))
    expect(change).toHaveBeenCalledExactlyOnceWith('2028-03-14', '2028-03-15')
  })

  it('allows navigating up to the current month but no further', () => {
    const { day } = setup('2028-02-01', '2028-02-02')
    const next = screen.getByRole('button', { name: 'tasks.nextMonth' })
    expect(next).toBeEnabled()
    fireEvent.click(next)
    expect(day('2028-03-15')).toBeInTheDocument()
    expect(next).toBeDisabled()
    fireEvent.click(next)
    expect(day('2028-04-01')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'tasks.previousMonth' }))
    expect(day('2028-02-29')).toBeInTheDocument()
    expect(next).toBeEnabled()
  })

  it.each(['ArrowRight', 'ArrowDown'])('keeps keyboard focus out of future dates using %s', (key) => {
    const { day } = setup('2028-03-01', '2028-03-02')
    day('2028-03-15').focus()
    fireEvent.keyDown(day('2028-03-15'), { key })
    expect(day('2028-03-15')).toHaveFocus()
    expect(screen.getByRole('button', { name: 'tasks.nextMonth' })).toBeDisabled()
  })

  it('opens the current month when supplied a future range', () => {
    const { day } = setup('2028-04-01', '2028-04-02')
    expect(day('2028-03-15')).toBeEnabled()
    expect(day('2028-04-01')).not.toBeInTheDocument()
  })
})
