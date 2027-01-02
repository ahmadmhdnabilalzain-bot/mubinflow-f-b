import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { LIVE_GAP_MS } from './coalesce.ts'
import { refreshLive } from './refresh.ts'

/** Lets answers arrive, and the pause between two reads of a busy screen pass. */
const tick = () => vi.advanceTimersByTimeAsync(LIVE_GAP_MS)

it('shows what changed last, without a read for every announcement', async () => {
  vi.useFakeTimers()
  const client = new QueryClient()
  let onServer = 1
  let reads = 0
  const waiting: (() => void)[] = []
  const observer = new QueryObserver(client, {
    queryKey: ['GET', '/ordering/board'],
    // The answer is what the server held when it was asked.
    queryFn: () => {
      reads += 1
      const value = onServer
      return new Promise<number>((resolve) => waiting.push(() => resolve(value)))
    },
  })
  const stop = observer.subscribe(() => undefined)
  // The screen's first read is under way when changes are announced.
  for (const value of [2, 3, 4]) {
    onServer = value
    refreshLive(client, ['GET', '/ordering/board'])
  }
  for (let i = 0; i < 6; i++) {
    waiting.shift()?.()
    await tick()
  }
  expect(client.getQueryData(['GET', '/ordering/board'])).toBe(4)
  expect(reads).toBeLessThanOrEqual(3)
  stop()
  client.clear()
  vi.useRealTimers()
})
