import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// jsdom does not implement ResizeObserver (used by the Navbar); a no-op
// stand-in is enough because tests never assert on layout.
if (typeof window !== 'undefined' && typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
}

// Lazy routes import their (mocked) page modules on first use, which can take
// longer than Testing Library's 1s default when the whole suite runs in parallel.
configure({ asyncUtilTimeout: 5000 })

// Vitest globals are disabled, so Testing Library cannot register its
// automatic cleanup; unmount rendered trees after every test explicitly.
afterEach(() => {
  cleanup()
})
