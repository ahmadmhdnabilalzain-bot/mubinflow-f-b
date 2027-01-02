/**
 * Screens that ask for the same thing at the same moment get one answer, worked out once. Nobody is given an answer
 * that was started before they asked: who comes while one is being worked out waits for the next, together with
 * everybody else who came meanwhile. So nothing is older than without this, and ten kitchen screens cost two reads.
 */
export function sharing(): <T>(key: string, make: () => Promise<T>) => Promise<T> {
  const running = new Map<string, Promise<unknown>>()
  const waiting = new Map<string, Promise<unknown>>()

  const start = <T>(key: string, make: () => Promise<T>): Promise<T> => {
    const started: Promise<T> = make().finally(() => {
      if (running.get(key) === started) running.delete(key)
    })
    running.set(key, started)
    return started
  }

  return <T>(key: string, make: () => Promise<T>): Promise<T> => {
    const queued = waiting.get(key) as Promise<T> | undefined
    if (queued) return queued
    const now = running.get(key)
    if (!now) return start(key, make)
    const next = now
      .catch(() => undefined)
      .then(() => {
        waiting.delete(key)
        return start(key, make)
      })
    waiting.set(key, next)
    return next
  }
}
