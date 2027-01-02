import { describe, expect, it } from 'vitest'
import { depositOf, held } from './returnables.ts'

const move = (type: 'received' | 'returned' | 'missing', qty: number, fils: number, date: string) => ({
  type,
  qty,
  fils,
  date,
})

describe('containers held', () => {
  it('gives back the oldest first', () => {
    const moves = [
      move('received', 2, 200, '2027-01-01'),
      move('received', 3, 300, '2027-01-05'),
      move('returned', 2, 200, '2027-01-06'),
    ]
    expect(held(moves)).toEqual({ qty: 3, fils: 300, oldestOn: '2027-01-05' })
    expect(held([...moves, move('missing', 3, 300, '2027-01-07')])).toEqual({
      qty: 0,
      fils: 0,
      oldestOn: null,
    })
  })

  it('shares a deposit so that nothing is left over with the last one', () => {
    const stock = { qty: 3, fils: 100, oldestOn: null }
    expect(depositOf(stock, 1)).toBe(33)
    expect(depositOf(stock, 3)).toBe(100)
  })
})
