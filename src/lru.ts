/**
 * Minimal insertion-order LRU on top of `Map`. Reads move the key to the most
 * recent position; inserts past `capacity` evict the least-recently-used key.
 *
 * Kept dependency-free and tiny on purpose — a later localStorage index layer
 * can wrap this without changing callers.
 */
export class Lru<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly capacity: number) {}

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.capacity) {
      const oldest = this.map.keys().next().value as K;
      this.map.delete(oldest);
    }
  }

  delete(key: K): void {
    this.map.delete(key);
  }

  /** Membership test without touching recency. */
  has(key: K): boolean {
    return this.map.has(key);
  }
}
