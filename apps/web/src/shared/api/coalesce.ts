/**
 * Reads again without ever reading twice at once. A change announced while a read is on its way is answered by one
 * more read after it, however many were announced, so nothing is missed and nothing piles up: at a busy hour a screen
 * that started a new read for every announcement kept the server working on answers nobody would look at.
 */
export function coalesce(read: () => Promise<unknown>): () => Promise<void> {
  let running: Promise<void> | null = null
  let again = false
  const run = async () => {
    try {
      // Set again by every announcement that arrives while reading.
      while (again) {
        again = false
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
