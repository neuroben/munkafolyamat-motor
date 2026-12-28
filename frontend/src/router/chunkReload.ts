/**
 * After a deploy the hashed chunk names change. A tab that was opened before
 * the deploy still references the old file names, so the next lazy route
 * import fails with a 404. These helpers detect that case and reload the page
 * once, which fetches the new index.html and therefore the new chunk names.
 *
 * The reload is triggered from the route error boundary, i.e. after React
 * Router has committed the failed navigation, so the reload lands on the page
 * the user was heading to. (A global `vite:preloadError` handler that calls
 * `preventDefault()` was tried and rejected: Vite then resolves the import with
 * `undefined`, and the reload races the navigation, leaving the user on the
 * previous page.)
 */
const CHUNK_ERROR_PATTERN =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError/i

const RELOAD_MARKER_KEY = 'formworkflow:chunk-reload-at'
const RELOAD_COOLDOWN_MS = 30_000

export const isChunkLoadError = (error: unknown): boolean => {
  if (error instanceof Error) {
    return CHUNK_ERROR_PATTERN.test(`${error.name}: ${error.message}`)
  }

  return typeof error === 'string' && CHUNK_ERROR_PATTERN.test(error)
}

/**
 * Reloads the page unless it was already reloaded for the same reason within
 * the cooldown window (guards against reload loops when the server is really
 * down). Returns `true` when a reload was triggered.
 */
export const reloadOnceForChunkError = (now: number = Date.now()): boolean => {
  try {
    const lastReloadAt = Number(window.sessionStorage.getItem(RELOAD_MARKER_KEY) ?? 0)
    if (Number.isFinite(lastReloadAt) && now - lastReloadAt < RELOAD_COOLDOWN_MS) {
      return false
    }

    window.sessionStorage.setItem(RELOAD_MARKER_KEY, String(now))
  } catch {
    // sessionStorage can be unavailable (privacy mode); never reload blindly.
    return false
  }

  window.location.reload()
  return true
}
