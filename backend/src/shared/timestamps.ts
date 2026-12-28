const NAIVE_ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

/**
 * Directus returns `timestamp without time zone` columns without an offset.
 * They hold UTC, so mark them as such; otherwise the browser reads them as
 * local time and shows them hours off.
 */
export const markAsUtc = (value: string): string => (NAIVE_ISO_TIMESTAMP.test(value) ? `${value}Z` : value)
