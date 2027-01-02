import { taxApi } from '@mubinflow/contracts'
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
