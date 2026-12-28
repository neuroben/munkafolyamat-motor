/** Date and time to the minute; an unreadable value is returned as it came. */
export const formatDateTime = (value: string, locale: string): string => {
  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) {
    return value
  }

  return date.toLocaleString(locale === 'hu' || locale === 'hu-HU' ? 'hu-HU' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
