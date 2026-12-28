import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAllWorkflowInstances, invalidateInstancesCache } from './getWorkflowInstances'

afterEach(() => { invalidateInstancesCache(); vi.unstubAllGlobals() })

describe('complete authorized workflow summary collection', () => {
  it('loads all bounded pages including records beyond the first 200', async () => {
    const offsets: number[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      const offset = Number(url.searchParams.get('offset'))
      expect(url.searchParams.get('limit')).toBe('200')
      offsets.push(offset)
      const data = Array.from({ length: Math.min(200, 425 - offset) }, (_, i) => ({ id: `instance-${offset + i}` }))
      return new Response(JSON.stringify({ data, total: 425, limit: 200, offset }))
    }))
    const result = await getAllWorkflowInstances()
    expect(result).toHaveLength(425)
    expect(result[424].id).toBe('instance-424')
    expect(offsets).toEqual([0, 200, 400])
  })

  it('never reports a partially loaded collection as complete', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: 'first' }], total: 2, limit: 200, offset: 0 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [], total: 2, limit: 200, offset: 1 }))))
    await expect(getAllWorkflowInstances()).rejects.toThrow('incomplete collection')
  })

  it('stops an old collection when its cache is invalidated', async () => {
    let finish!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve })))
    const pending = getAllWorkflowInstances()
    invalidateInstancesCache()
    finish(new Response(JSON.stringify({ data: [], total: 0, limit: 200, offset: 0 })))
    await expect(pending).rejects.toThrow('invalidated')
  })
})
