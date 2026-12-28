// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAllWorkflowInstances, invalidateInstancesCache } from '../api/getWorkflowInstances'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import type { FormInstance } from '../types'
import TaskList from './TaskList'

vi.mock('../api/getWorkflowInstances', () => ({ getAllWorkflowInstances: vi.fn(), invalidateInstancesCache: vi.fn() }))

const instance = (id: string, title: string): FormInstance => ({
  id, templateId: id, templateTitle: title, createdBy: 'user-1',
  dateCreated: new Date().toISOString(), isClosed: false, currentStepIndex: 0,
  actors: { states: [{ index: 0, name: 'Review', actor: 'user-1' }] },
})
const instances = [instance('z', 'Zulu'), instance('a', 'Alpha')]
const renderPage = () => renderWithRouter([{ path: '/', element: <TaskList /> }], { user: createTestUser() })
const tab = (key: string) => screen.getByRole('tab', { name: new RegExp(`^tasks.${key}`) })

const groupedInstances = () => ['needsAction', 'group', 'ahead', 'completed', 'submitted'].flatMap(kind =>
  Array.from({ length: 45 }, (_, i): FormInstance => ({
    ...instance(`${kind}-${i}`, `${kind} ${String(i).padStart(2, '0')}`),
    createdBy: kind === 'submitted' ? 'user-1' : 'other-user',
    dateCreated: '2026-11-09T10:00:00Z',
    currentStepIndex: kind === 'completed' ? 1 : 0,
    actors: { states: kind === 'ahead' ? [
      { index: 0, name: 'Beadás', actor: 'other-user' }, { index: 1, name: 'Jóváhagyás', actor: 'user-1' },
    ] : kind === 'completed' ? [
      { index: 0, name: 'Beadás', actor: 'user-1' }, { index: 1, name: 'Jóváhagyás', actor: 'other-user' },
    ] : [{ index: 0, name: 'Beadás', actor: kind === 'submitted' ? 'other-user' : 'user-1', assignmentType: kind === 'group' ? 'group' : 'user' }] },
  })))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAllWorkflowInstances).mockResolvedValue(instances)
})

describe('task page', () => {
  it.each([
    ['needsAction', 'needsMyAction'], ['group', 'groupActionRequired'],
    ['ahead', 'participationTitle'], ['completed', 'participationTitle'], ['submitted', 'submittedByMe'],
  ])('filters every %s item before applying the 20-row display limit', async (kind, label) => {
    vi.mocked(getAllWorkflowInstances).mockResolvedValue(groupedInstances())
    renderPage()
    await screen.findByText('needsAction 00')
    fireEvent.click(tab(label))
    if (kind === 'completed') fireEvent.click(screen.getByRole('button', { name: /^tasks.participationCompleted/ }))
    expect(await screen.findByText(`${kind} 00`)).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(21)
    expect(screen.queryByText(`${kind} 44`)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /common.next/ }))
    expect(await screen.findByText(`${kind} 20`)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'tasks.filterTitleLabel' }), { target: { value: `${kind} 44` } })
    expect(await screen.findByText(`${kind} 44`)).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /common.next/ })).not.toBeInTheDocument()
    expect(getAllWorkflowInstances).toHaveBeenCalledOnce()
  })

  it('shows full participation counts and counts overlapping participation only once on the main tab', async () => {
    const overlapping: FormInstance = {
      ...instance('overlap', 'Overlapping'), createdBy: 'other-user', currentStepIndex: 1,
      actors: { states: [{ index: 0, name: 'Beadás', actor: 'user-1' }, { index: 1, name: 'Jóváhagyás', actor: 'other-user' }, { index: 2, name: 'Teljesítés', actor: 'user-1' }] },
    }
    vi.mocked(getAllWorkflowInstances).mockResolvedValue([...groupedInstances(), overlapping])
    renderPage()
    await screen.findByText('needsAction 00')
    expect(tab('participationTitle')).toHaveTextContent('91')
    fireEvent.click(tab('participationTitle'))
    expect(screen.getByRole('button', { name: /^tasks.participationAhead/ })).toHaveTextContent('46')
    expect(screen.getByRole('button', { name: /^tasks.participationCompleted/ })).toHaveTextContent('46')
  })

  it('sorts the complete group before taking the current page', async () => {
    vi.mocked(getAllWorkflowInstances).mockResolvedValue(groupedInstances())
    renderPage()
    await screen.findByText('needsAction 00')
    fireEvent.click(screen.getByRole('button', { name: /tasks.formColumn/ }))
    fireEvent.click(screen.getByRole('button', { name: /tasks.formColumn/ }))
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('needsAction 44')
  })
  it('opens a request from its name and announces the sorting', async () => {
    renderPage()

    expect(await screen.findByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/form-view/instance/a')
    expect(screen.getByRole('link', { name: 'common.open: Alpha' })).toHaveAttribute('href', '/form-view/instance/a')
    expect(screen.getByRole('columnheader', { name: /tasks.updatedColumn/ })).toHaveAttribute('aria-sort', 'descending')

    fireEvent.click(screen.getByRole('button', { name: /tasks.formColumn/ }))
    expect(screen.getByRole('columnheader', { name: /tasks.formColumn/ })).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByRole('columnheader', { name: /tasks.updatedColumn/ })).not.toHaveAttribute('aria-sort')
  })

  it('keeps detailed filters discoverable after the tray is closed and allows removing one', async () => {
    renderPage()
    await screen.findByText('Alpha')
    const refine = screen.getByRole('button', { name: 'tasks.refineFilters' })
    expect(refine).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('searchbox', { name: 'tasks.filterActorLabel' })).not.toBeInTheDocument()
    fireEvent.click(refine)
    fireEvent.change(screen.getByRole('searchbox', { name: 'tasks.filterActorLabel' }), { target: { value: 'unknown person' } })
    fireEvent.click(refine)
    expect(refine).toHaveAttribute('aria-expanded', 'false')
    const chip = screen.getByRole('button', { name: /tasks.filterActorLabel: unknown person/ })
    expect(chip).toBeInTheDocument()
    fireEvent.click(chip)
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /tasks.filterActorLabel: unknown person/ })).not.toBeInTheDocument()
  })

  it('filters status directly and clears it through its applied filter chip', async () => {
    renderPage()
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByRole('button', { name: 'tasks.filterStatusClosed' }))
    await screen.findByText('tasks.emptyFiltered')
    expect(screen.getByRole('button', { name: 'tasks.filterStatusClosed', pressed: true })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('group', { name: 'tasks.activeFilters' })).getByRole('button', { name: 'tasks.filterStatusClosed' }))
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'tasks.filterStatusAll', pressed: true })).toBeInTheDocument()
  })

  it('shows loading before an empty result is known', async () => {
    let finish!: (result: FormInstance[]) => void
    vi.mocked(getAllWorkflowInstances).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    expect(screen.queryByText('tasks.emptyTitle')).not.toBeInTheDocument()
    finish([])
    expect(await screen.findByText('tasks.emptyTitle')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('offers retry on load failure and replaces the error after success', async () => {
    vi.mocked(getAllWorkflowInstances).mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.failedToLoadData')
    expect(screen.queryByText('tasks.emptyTitle')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(invalidateInstancesCache).toHaveBeenCalledTimes(2)
  })

  it('preserves the active tab and sorting when filters are cleared', async () => {
    renderPage()
    await screen.findByText('Alpha')
    fireEvent.click(tab('submittedByMe'))
    fireEvent.click(screen.getByRole('button', { name: /tasks.formColumn/ }))
    const input = screen.getByRole('searchbox', { name: 'tasks.filterTitleLabel' })
    fireEvent.change(input, { target: { value: 'no match' } })
    expect(await screen.findByText('tasks.emptyFiltered')).toBeInTheDocument()
    expect(tab('submittedByMe')).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'tasks.clearFilters' }))
    await screen.findByText('Alpha')
    expect(tab('submittedByMe')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Alpha')
  })

  it('keeps the automatically selected view when filtering removes all of its tasks', async () => {
    renderPage()
    await screen.findByText('Alpha')
    expect(tab('needsMyAction')).toHaveAttribute('aria-selected', 'true')
    fireEvent.change(screen.getByRole('searchbox', { name: 'tasks.filterTitleLabel' }), { target: { value: 'missing' } })
    await screen.findByText('tasks.emptyFiltered')
    expect(tab('needsMyAction')).toHaveAttribute('aria-selected', 'true')
  })

  it('selects a complete custom range directly from More filters and resets it', async () => {
    renderPage()
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByRole('button', { name: 'tasks.refineFilters' }))
    const range = screen.getByRole('button', { name: 'tasks.rangeSelection' })
    fireEvent.click(range)
    const buttons = screen.getByRole('region', { name: 'tasks.rangeCalendar' }).querySelectorAll<HTMLButtonElement>('[data-day]')
    fireEvent.click(buttons[0])
    expect(screen.getByRole('button', { name: 'tasks.filterDateLabel' })).toHaveTextContent('tasks.filterDatePresetAll')
    fireEvent.click(buttons[0])
    expect(screen.getByRole('button', { name: 'tasks.filterDateLabel' })).toHaveTextContent('tasks.filterDatePresetCustom')
    expect(range).toHaveAttribute('aria-expanded', 'false')
    expect(range).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'tasks.filterDateLabel' }))
    fireEvent.click(screen.getByRole('button', { name: 'tasks.filterDatePresetAll' }))
    expect(range).toHaveTextContent('tasks.filterDatePresetCustom')
    fireEvent.click(screen.getByRole('button', { name: 'tasks.filterDateLabel' }))
    fireEvent.click(screen.getByRole('button', { name: 'tasks.filterDatePresetCustom' }))
    expect(screen.getByRole('region', { name: 'tasks.rangeCalendar' })).toBeInTheDocument()
  })

  it('supports arrow and boundary navigation for main tabs', async () => {
    renderPage()
    await screen.findByText('Alpha')
    fireEvent.keyDown(tab('needsMyAction'), { key: 'ArrowRight' })
    expect(tab('groupActionRequired')).toHaveFocus()
    fireEvent.keyDown(tab('groupActionRequired'), { key: 'End' })
    expect(tab('submittedByMe')).toHaveFocus()
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tab('submittedByMe').id)
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'))
  })

  it('keeps the participation subview when filters are cleared', async () => {
    renderPage()
    await screen.findByText('Alpha')
    fireEvent.click(tab('participationTitle'))
    fireEvent.click(screen.getByRole('button', { name: /^tasks.participationCompleted/ }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'tasks.filterTitleLabel' }), { target: { value: 'missing' } })
    await screen.findByText('tasks.emptyFiltered')
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'tasks.clearFilters' }))
    expect(screen.getByRole('button', { name: /^tasks.participationCompleted/ })).toHaveAttribute('aria-pressed', 'true')
    expect(tab('participationTitle')).toHaveAttribute('aria-selected', 'true')
  })

  it.each(['All', 'Today', 'Last7', 'Last30', 'ThisMonth'])('keeps current tasks visible for the %s period', async (period) => {
    renderPage()
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByRole('button', { name: 'tasks.filterDateLabel' }))
    fireEvent.click(screen.getByRole('button', { name: `tasks.filterDatePreset${period}` }))
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByLabelText('tasks.filterDateCustomFromLabel')).not.toBeInTheDocument()
  })
})
