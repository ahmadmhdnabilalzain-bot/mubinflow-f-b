import { orderingApi, taxApi } from '@mubinflow/contracts'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('reads every page of a list, keeping the filters', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
  const asked: string[] = []
  const pages: Record<string, unknown> = {
    '': { items: [{ number: '3' }, { number: '2' }], nextCursor: '2' },
    '2': { items: [{ number: '1' }], nextCursor: null },
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const query = new URL(url, 'http://localhost').searchParams
    asked.push(`${query.get('search')} ${query.get('limit')}`)
    return new Response(JSON.stringify(pages[query.get('cursor') ?? '']))
  })
  const { callAll } = await import('./client.ts')
  const all = await callAll(taxApi.listInvoices, { search: 'gulf' })
  expect(all.map((i) => i.number)).toEqual(['3', '2', '1'])
  expect(asked).toEqual(['gulf 200', 'gulf 200'])
})

it('sends a change that is already on its way only once', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
  const keys: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: { headers: Record<string, string> }) => {
    keys.push(init.headers['idempotency-key'] ?? '')
    return new Response('{}')
  })
  const { call } = await import('./client.ts')
  const open = (channel: 'counter' | 'takeaway') => call(orderingApi.openOrder, { body: { channel } })
  await Promise.all([open('counter'), open('counter'), open('takeaway')])
  expect(keys).toHaveLength(2)
  // Answered, the same words are a new change.
  await open('counter')
  expect(new Set(keys).size).toBe(3)
})
