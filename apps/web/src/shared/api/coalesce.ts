/**
 * The order board and the kitchen's tickets change many times a second in a busy venue, and nobody reads them that
 * fast: thirty screens asking after every change kept the server behind. So each screen leaves this long between two
 * reads of one of them while changes keep coming. Everything else is read as soon as it changes.
 */
export const LIVE_GAP_MS = 1_000
const PACED: ReadonlySet<unknown> = new Set(['/ordering/board', '/ordering/kitchen'])

/** How long to leave between two reads of what is at this path of the API. */
export const gapFor = (path: unknown) => (PACED.has(path) ? LIVE_GAP_MS : 0)

/**
 * Reads again without ever reading twice at once. A change announced while a read is on its way is answered by one
 * more read after it, however many were announced, so nothing is missed and nothing piles up. A change after a quiet
 * spell is read at once; the next read starts no sooner than `atLeast` after the one before.
 */
export function coalesce(read: () => Promise<unknown>, atLeast = 0): () => Promise<void> {
  let running: Promise<void> | null = null
  let again = false
  let started = Number.NEGATIVE_INFINITY
  const run = async () => {
    try {
      // Set again by every announcement that arrives while reading.
      while (again) {
        const early = started + atLeast - Date.now()
        if (early > 0) await new Promise((resolve) => setTimeout(resolve, early))
        // Cleared only now: what was announced while waiting is in the read that starts here.
        again = false
        started = Date.now()
        await read()
      }
    } finally {
      running = null
    }
  }
  return () => {
    again = true
    running ??= run()
    return running
  }
}
