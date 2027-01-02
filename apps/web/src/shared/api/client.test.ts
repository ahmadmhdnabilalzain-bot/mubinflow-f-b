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

it('asks once for a new record, and sends every time what is done to one', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string> }) => {
    asked.push(`${url} ${init.headers['idempotency-key']}`)
    return new Response('{}')
  })
  const { call } = await import('./client.ts')
  const open = () => call(orderingApi.openOrder, { body: { channel: 'counter' } })
  await Promise.all([open(), open()])
  expect(asked).toHaveLength(1)
  // The same dish twice, and the same money twice, to one order and one bill: each is its own.
  const dish = { params: { id: 'o1' }, body: { lines: [], send: true } }
  await Promise.all([call(orderingApi.addLines, dish), call(orderingApi.addLines, dish)])
  expect(asked).toHaveLength(3)
  expect(new Set(asked.map((a) => a.split(' ')[1])).size).toBe(3)
})
