// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { isChunkLoadError, reloadOnceForChunkError } from './chunkReload'

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://app/assets/Profile-abc.js',
    'error loading dynamically imported module: https://app/assets/Profile-abc.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/FormViewer-abc.css',
  ])('detects %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true)
  })

  it('ignores unrelated errors', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError({ status: 404 })).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
  })
})

describe('reloadOnceForChunkError', () => {
  afterEach(() => {
    window.sessionStorage.clear()
  })

  it('does not reload again within the cooldown window (no reload loop)', () => {
    const now = 1_000_000
    window.sessionStorage.setItem('formworkflow:chunk-reload-at', String(now - 5_000))
    expect(reloadOnceForChunkError(now)).toBe(false)
  })
})
