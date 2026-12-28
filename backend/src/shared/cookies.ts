/** Removes every cookie with the given name from a `Cookie` header, keeping the rest as sent. */
export const removeCookie = (cookieHeader: string, cookieName: string): string =>
  cookieHeader
    .split(';')
    .map((entry) => entry.trim())
    .filter((entry) => entry && entry.split('=', 1)[0]?.trim() !== cookieName)
    .join('; ')

export const parseCookies =(cookieHeader: string | undefined): Record<string, string> => {
  if (!cookieHeader) {
    return {}
  }

  return cookieHeader
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce<Record<string, string>>((accumulator, entry) => {
      const separatorIndex = entry.indexOf('=')
      if (separatorIndex <= 0) {
        return accumulator
      }

      const name = entry.slice(0, separatorIndex).trim()
      const value = entry.slice(separatorIndex + 1).trim()
      if (!name) {
        return accumulator
      }

      accumulator[name] = decodeURIComponent(value)
      return accumulator
    }, {})
}
