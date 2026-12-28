import { useCallback, useEffect } from 'react'
import { useBeforeUnload, useBlocker, type Blocker, type BlockerFunction } from 'react-router'

/**
 * Guards a page with unsaved changes against both in-app navigation
 * (`useBlocker`) and tab close / reload (`useBeforeUnload`).
 *
 * - Only real location changes are blocked (pathname or search). Clicking a
 *   link to the page you are already on, or a pure hash change, no longer
 *   pops the "leave without saving?" dialog.
 * - If the changes get saved while the dialog is open, the pending
 *   navigation is reset instead of leaving the dialog stuck (pattern from the
 *   React Router navigation-blocking guide).
 */
export const useUnsavedChangesGuard = (hasUnsavedChanges: boolean): Blocker => {
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      hasUnsavedChanges &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
    [hasUnsavedChanges],
  )

  const blocker = useBlocker(shouldBlock)

  useEffect(() => {
    if (blocker.state === 'blocked' && !hasUnsavedChanges) {
      blocker.reset()
    }
  }, [blocker, hasUnsavedChanges])

  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (hasUnsavedChanges) {
          event.preventDefault()
          Reflect.set(event, 'returnValue', '')
        }
      },
      [hasUnsavedChanges],
    ),
  )

  return blocker
}
