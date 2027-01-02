import { expect, it } from 'vitest'
import { needsBatch, ownBatchCode } from './batches.ts'

it('keeps cold and risky food traceable, and leaves dry goods and packaging alone', () => {
  expect(needsBatch({ storage: 'chilled', category: 'vegetables' })).toBe(true)
  expect(needsBatch({ storage: 'frozen', category: 'bakery' })).toBe(true)
  expect(needsBatch({ storage: 'ambient', category: 'seafood' })).toBe(true)
  expect(needsBatch({ storage: 'ambient', category: 'dry' })).toBe(false)
  expect(needsBatch({ storage: 'ambient', category: 'packaging' })).toBe(false)
  expect(ownBatchCode(12, 0)).toBe('D12-1')
})
