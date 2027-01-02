/** If the power fails half-way the demo is made again, so there is no need to wait for the disk at every step. */
export function withoutWaiting(databaseUrl: string): string {
  const url = new URL(databaseUrl)
  url.searchParams.set('options', '-c synchronous_commit=off')
  return url.href
}
