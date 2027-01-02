/**
 * Things a person entered, kept on their phone until the server has them. Pure: where they are kept and how they are
 * sent is passed in.
 */
export interface Waiting {
  /** A newer entry with the same key replaces the older one. */
  key: string
}

export interface OutboxIO<T extends Waiting> {
  load(): T[]
  keep(entries: readonly T[]): void
  send(entry: T): Promise<void>
  /** True when it is worth trying again later; anything else is the server saying no. */
  later(error: unknown): boolean
  /** Entries that must wait, such as those of another branch. */
  holds?(entry: T): boolean
}

export interface OutboxState<T> {
  waiting: readonly T[]
  refused: readonly { entry: T; error: unknown }[]
}

export function createOutbox<T extends Waiting>(io: OutboxIO<T>) {
  let state: OutboxState<T> = { waiting: io.load(), refused: [] }
  let sending: Promise<void> | null = null
  const listeners = new Set<() => void>()
  const set = (next: OutboxState<T>) => {
    state = next
    io.keep(state.waiting)
    for (const listener of listeners) listener()
  }
  const without = (key: string) => state.refused.filter((r) => r.entry.key !== key)

  const drain = async () => {
    for (;;) {
      const entry = state.waiting.find((e) => !io.holds?.(e))
      if (!entry) return
      let refused: unknown
      try {
        await io.send(entry)
      } catch (error) {
        if (io.later(error)) return
        refused = error ?? 'refused'
      }
      set({
        // Typed again while it was on its way: the newer entry still has to go.
        waiting: state.waiting.filter((e) => e !== entry),
        refused: refused === undefined ? state.refused : [...without(entry.key), { entry, error: refused }],
      })
    }
  }

  /** Sends what waits, one after another and in the order entered. Safe to call at any time. */
  const flush = (): Promise<void> => {
    sending ??= drain().finally(() => {
      sending = null
    })
    return sending
  }

  return {
    flush,
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    add(entry: T) {
      set({
        waiting: [...state.waiting.filter((e) => e.key !== entry.key), entry],
        refused: without(entry.key),
      })
      return flush()
    },
    dismiss(key: string) {
      set({ waiting: state.waiting, refused: without(key) })
    },
  }
}
