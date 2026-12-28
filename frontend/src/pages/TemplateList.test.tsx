// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getTemplates, invalidateTemplateListCache, type TemplatePage } from '../api/getTemplates'
import { createTestUser, renderWithRouter } from '../test/renderWithRouter'
import type { Capability, Template } from '../types'
import TemplateList from './TemplateList'

vi.mock('../api/getTemplates', () => ({ getTemplates: vi.fn(), invalidateTemplateListCache: vi.fn() }))
const templates = Array.from({ length: 45 }, (_, i) => ({
  id: `template-${i}`, title: i === 40 ? 'Konferencia' : `Sablon ${String(i + 1).padStart(2, '0')}`,
  description: i === 0 ? 'Bérszámfejtés' : '', user_created: 'user-1', date_created: '2026-11-01T10:00:00Z',
})) as Template[]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTemplates).mockImplementation(async ({ page = 1, search = '' } = {}) => {
    const filtered = templates.filter((item) => `${item.title} ${item.description}`.toLowerCase().includes(search.toLowerCase()))
    return { data: filtered.slice((page - 1) * 20, page * 20), total: filtered.length, page, perPage: 20 }
  })
})
const renderPage = (capabilities: Capability[] = []) =>
  renderWithRouter([{ path: '/', element: <TemplateList /> }], { user: createTestUser(), capabilities })

describe('server paginated templates', () => {
  it('shows 20 templates per page and handles the final partial page', async () => {
    renderPage()
    await screen.findByText('Sablon 01')
    expect(screen.getAllByRole('row')).toHaveLength(21)
    expect(screen.getByRole('button', { name: 'common.previous' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'common.next' }))
    await screen.findByText('Sablon 21')
    expect(getTemplates).toHaveBeenLastCalledWith({ page: 2, search: '' })
    expect(screen.queryByText('Sablon 01')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.next' }))
    await screen.findByText('Konferencia')
    expect(screen.getAllByRole('row')).toHaveLength(6)
    expect(screen.getByRole('button', { name: 'common.next' })).toBeDisabled()
  })

  it('searches the full collection only on submit and resets to page one', async () => {
    renderPage()
    await screen.findByText('Sablon 01')
    fireEvent.click(screen.getByRole('button', { name: 'common.next' }))
    await screen.findByText('Sablon 21')
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: '  Konferencia  ' } })
    expect(getTemplates).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Sablon 21')).toBeInTheDocument()
    fireEvent.submit(screen.getByRole('search'))
    await screen.findByText('Konferencia')
    expect(getTemplates).toHaveBeenLastCalledWith({ page: 1, search: 'Konferencia' })
    expect(screen.queryByRole('navigation', { name: 'templates.pagination' })).not.toBeInTheDocument()
    fireEvent.change(input, { target: { value: '' } })
    expect(screen.getByText('Konferencia')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'templates.searchButton' }))
    await screen.findByText('Sablon 01')
  })

  it('submits description searches with Enter', async () => {
    renderPage()
    await screen.findByText('Sablon 01')
    await userEvent.setup().type(screen.getByRole('searchbox'), 'Bérszámfejtés{Enter}')
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(2))
    expect(getTemplates).toHaveBeenLastCalledWith({ page: 1, search: 'Bérszámfejtés' })
  })

  it('shows no matches only after the server responds', async () => {
    renderPage()
    await screen.findByText('Sablon 01')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } })
    fireEvent.submit(screen.getByRole('search'))
    expect(await screen.findByText('templates.noMatches')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('ignores late responses for an earlier query', async () => {
    let finish!: (page: TemplatePage) => void
    vi.mocked(getTemplates).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('common.loading')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Konferencia' } })
    fireEvent.submit(screen.getByRole('search'))
    await screen.findByText('Konferencia')
    finish({ data: templates.slice(0, 20), total: 45, page: 1, perPage: 20 })
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(2))
    expect(screen.queryByText('Sablon 01')).not.toBeInTheDocument()
  })

  it('shows the creator, the date and editing only to template editors', async () => {
    const { unmount } = renderPage()
    await screen.findByText('Sablon 01')
    expect(screen.getByLabelText('Bérszámfejtés')).toBeInTheDocument()
    expect(screen.queryByText('Bérszámfejtés')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'templates.startInstance: Sablon 01' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sablon 01' })).toHaveAttribute('href', '/form-view/template/template-0')
    expect(screen.queryByText('templates.createdByColumn')).not.toBeInTheDocument()
    expect(screen.queryByText('templates.createdAtColumn')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'templates.edit: Sablon 01' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'templates.createNew' })).not.toBeInTheDocument()
    unmount()

    renderPage(['templates:edit'])
    await screen.findByText('Sablon 01')
    expect(screen.getByRole('columnheader', { name: 'templates.createdByColumn' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'templates.createdAtColumn' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'templates.edit: Sablon 01' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'templates.createNew' })).toBeInTheDocument()
  })

  it('suggests creating a template only to those who can', async () => {
    vi.mocked(getTemplates).mockResolvedValue({ data: [], total: 0, page: 1, perPage: 20 })
    const { unmount } = renderPage()
    expect(await screen.findByText('templates.empty')).toBeInTheDocument()
    unmount()

    renderPage(['templates:edit'])
    expect(await screen.findByText('templates.emptyWithCta')).toBeInTheDocument()
  })

  it('retries a failed request', async () => {
    vi.mocked(getTemplates).mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('errors.failedToLoadData')
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    await screen.findByText('Sablon 01')
    expect(invalidateTemplateListCache).toHaveBeenCalledOnce()
  })
})
