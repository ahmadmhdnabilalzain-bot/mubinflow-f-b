import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { refreshLive } from './refresh.ts'

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

it('shows what changed last, without a read for every announcement', async () => {
  const client = new QueryClient()
  let onServer = 1
  let reads = 0
  const waiting: (() => void)[] = []
  const observer = new QueryObserver(client, {
    queryKey: ['board'],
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
    refreshLive(client, ['board'])
  }
  for (let i = 0; i < 6; i++) {
    waiting.shift()?.()
    await tick()
  }
  expect(client.getQueryData(['board'])).toBe(4)
  expect(reads).toBeLessThanOrEqual(3)
  stop()
  client.clear()
})
