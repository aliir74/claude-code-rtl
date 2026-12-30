/**
 * A bounded least-recently-used cache.
 *
 * Render hooks re-run on every redraw and every resize, so a shaped message
 * must not pay for fribidi again each time. Map preserves insertion order, so
 * deleting and re-inserting a key on every touch makes the oldest key the
 * first one the iterator yields.
 */
export class LruCache<V> {
  private readonly capacity: number
  private readonly entries = new Map<string, { value: V }>()

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.trunc(capacity))
  }

  get size(): number {
    return this.entries.size
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined

    this.entries.delete(key)
    this.entries.set(key, entry)

    return entry.value
  }

  set(key: string, value: V): void {
    if (this.entries.has(key)) this.entries.delete(key)
    this.entries.set(key, { value })

    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.capacity) break
      this.entries.delete(oldest)
    }
  }
}
