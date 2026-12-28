// Shared Vitest setup: ensure `localStorage` is always a working in-memory Storage
// under Node 22+ / jsdom without a file URL, eliminating per-test polyfills.

class MemoryStorage implements Storage {
  private map = new Map<string, string>()

  get length(): number {
    return this.map.size
  }

  clear(): void {
    this.map.clear()
  }

  getItem(key: string): string | null {
    return this.map.get(String(key)) ?? null
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null
  }

  removeItem(key: string): void {
    this.map.delete(String(key))
  }

  setItem(key: string, value: string): void {
    this.map.set(String(key), String(value))
  }
}

function hasWorkingStorage(s: unknown): s is Storage {
  return (
    typeof s === 'object' &&
    s !== null &&
    typeof (s as Storage).getItem === 'function' &&
    typeof (s as Storage).setItem === 'function' &&
    typeof (s as Storage).removeItem === 'function' &&
    typeof (s as Storage).clear === 'function'
  )
}

if (!hasWorkingStorage(globalThis.localStorage)) {
  const store = new MemoryStorage()
  Object.defineProperty(globalThis, 'localStorage', {
    value: store,
    configurable: true,
    writable: true,
  })
}
