/** Concurrency-limited map, without an external `p-limit` dependency. */
export const mapWithConcurrencyLimit = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 5
  const results = new Array<R>(items.length)
  let nextIndex = 0

  const runners = Array.from(
    { length: Math.min(safeLimit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const current = nextIndex
        nextIndex += 1
        results[current] = await worker(items[current] as T, current)
      }
    },
  )

  await Promise.all(runners)
  return results
}
