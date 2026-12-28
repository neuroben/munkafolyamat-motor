/**
 * Normalizes the `?return=` value used after login so it can only ever point
 * to a path inside this application (no open redirect). Mirrors the backend
 * `sanitizeReturnPath` in `backend/src/modules/saml/samlService.ts`, and in
 * addition rejects backslash and control-character tricks that browsers
 * normalize into protocol-relative URLs (e.g. `/\evil.example`).
 */
export const safeReturnPath = (value: string | null | undefined, fallback = '/'): string => {
  const trimmed = String(value ?? '').trim()

  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback
  }

  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) {
    return fallback
  }

  // Never bounce back to the login page itself.
  if (trimmed === '/login' || trimmed.startsWith('/login?') || trimmed.startsWith('/login/')) {
    return fallback
  }

  return trimmed
}
