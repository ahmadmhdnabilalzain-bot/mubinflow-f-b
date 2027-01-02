import { describe, expect, it } from 'vitest'
import { withBag } from './cart.ts'

describe('the optional carrier bag', () => {
  const dish = { key: 'a', input: { menuItemId: 'dish', qty: 2_000 } }

  it('is added only when ticked, once, and taken out again', () => {
    const ticked = withBag([dish], 'bag', true)
    expect(ticked.map((l) => [l.input.menuItemId, l.input.qty])).toEqual([
      ['dish', 2_000],
      ['bag', 1_000],
    ])
    expect(withBag(ticked, 'bag', true)).toEqual(ticked)
    expect(withBag(ticked, 'bag', false)).toEqual([dish])
  })
})
