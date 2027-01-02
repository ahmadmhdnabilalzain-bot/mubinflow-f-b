/**
 * What the server says now, or nothing where it cannot be asked: without a connection the screen must go on with
 * what it has rather than wait for an answer that does not come.
 */
export async function askServer<T>(read: () => Promise<T | undefined>, ms = 3_000): Promise<T | undefined> {
  if (!navigator.onLine) return undefined
  return Promise.race([read(), new Promise<undefined>((resolve) => setTimeout(resolve, ms))])
}
