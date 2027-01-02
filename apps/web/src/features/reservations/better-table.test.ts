import { describe, expect, it } from 'vitest'
import { betterTable } from './better-table.ts'

const table = (id: string, minSpendFils: number, more: Record<string, unknown> = {}) => ({
  id,
  status: 'free' as const,
  features: [] as ('view' | 'bar')[],
  price: { minSpendFils } as never,
  ...more,
})

describe('a table worth more', () => {
  const plain = table('a', 20_000)
  const view = table('b', 60_000, { features: ['view'] })
  const dearer = table('c', 90_000, { features: ['view'] })

  it('offers the smallest step up to a free table with a view', () => {
    expect(betterTable([plain, dearer, view], 'a')?.id).toBe('b')
  })

  it('offers nothing without a table taken, to somebody with a view, or where it costs no more', () => {
    expect(betterTable([plain, view], null)).toBeNull()
    expect(betterTable([view, dearer], 'b')).toBeNull()
    expect(betterTable([plain, table('d', 20_000, { features: ['view'] })], 'a')).toBeNull()
    expect(betterTable([plain, { ...view, status: 'taken' as const }], 'a')).toBeNull()
  })
})
