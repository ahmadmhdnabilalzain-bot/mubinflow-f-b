/** A small seeded generator (mulberry32), so that a failing day can be played again from its seed. */
export function random(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  /** A whole number from low to high, both ends included. */
  const between = (low: number, high: number) => low + Math.floor(next() * (high - low + 1))
  return {
    between,
    chance: (p: number) => next() < p,
    pick: <T>(list: readonly T[]): T => list[between(0, list.length - 1)] as T,
    /** A UUID that depends on the seed only. */
    id: () => {
      const hex = (n: number) => Array.from({ length: n }, () => between(0, 15).toString(16)).join('')
      return `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`
    },
  }
}
export type Random = ReturnType<typeof random>
