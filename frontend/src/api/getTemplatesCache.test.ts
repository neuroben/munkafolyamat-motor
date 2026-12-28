import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getTemplateForEditing,
  getTemplates,
  getWorkflowTemplate,
  invalidateTemplateCache,
  invalidateTemplateListCache,
} from './getTemplates'

describe('getTemplates cache', () => {
  afterEach(() => {
    invalidateTemplateListCache()
    invalidateTemplateCache()
    vi.restoreAllMocks()
  })

  it('never serves the restricted template to the editor', async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(
      JSON.stringify({ data: { id: 'template-1', source: url } }),
      { status: 200 },
    ))
    vi.stubGlobal('fetch', fetchMock)

    const restricted = await getWorkflowTemplate('template-1')
    const editable = await getTemplateForEditing('template-1')

    expect(restricted.source).toContain('/templates/template-1')
    expect(restricted.source).not.toContain('/editor')
    expect(editable.source).toContain('/templates/template-1/editor')
  })

  it('refetches the list after invalidation', async () => {
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      return new Response(JSON.stringify({ data: calls === 1 ? ['a'] : ['a', 'b'], total: calls, page: 1, perPage: 20 }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    expect((await getTemplates()).data).toEqual(['a'])
    invalidateTemplateListCache()
    expect((await getTemplates()).data).toEqual(['a', 'b'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('caches each page and query separately', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ data: [], total: 0, page: 1, perPage: 20 })))
    vi.stubGlobal('fetch', fetchMock)
    await getTemplates({ page: 1, search: 'Beszerzés' })
    await getTemplates({ page: 2, search: 'Beszerzés' })
    await getTemplates({ page: 1, search: 'Másik' })
    await getTemplates({ page: 1, search: 'Beszerzés' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const url = new URL(String(fetchMock.mock.calls[1]?.[0]), 'http://localhost')
    expect(url.searchParams.get('page')).toBe('2')
    expect(url.searchParams.get('perPage')).toBe('20')
    expect(url.searchParams.get('search')).toBe('Beszerzés')
  })
})
