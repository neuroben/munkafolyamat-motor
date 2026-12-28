import { describe, expect, it } from 'vitest'
import { AppError } from '../shared/errors.js'
import { assertDirectusOk } from '../modules/directus/directusApiClient.js'

const failedResponse = (status: number, body: string): Response =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

describe('assertDirectusOk', () => {
  it('preserves upstream 4xx status while keeping the error code', async () => {
    const response = failedResponse(404, JSON.stringify({ errors: [{ message: 'Not found' }] }))

    const error = await assertDirectusOk(response, 'Fetch failed').catch((value: unknown) => value)

    expect(error).toBeInstanceOf(AppError)
    expect((error as AppError).statusCode).toBe(404)
    expect((error as AppError).code).toBe('DIRECTUS_REQUEST_FAILED')
  })

  it('collapses upstream 5xx to 502', async () => {
    const response = failedResponse(500, 'boom')

    const error = await assertDirectusOk(response, 'Fetch failed').catch((value: unknown) => value)

    expect(error).toBeInstanceOf(AppError)
    expect((error as AppError).statusCode).toBe(502)
  })
})
