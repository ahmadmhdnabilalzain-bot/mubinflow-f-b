import { describe, expect, it } from 'vitest'
import { type PastLine, usualOf } from './usual.ts'

const line = (menuItemId: string, qty = 1_000): PastLine => ({ menuItemId, qty, options: [], choices: [] })
const ids = (lines: PastLine[] | undefined) => lines?.map((l) => l.menuItemId)

describe('the usual', () => {
  it('is what they had last time while there is little to go by', () => {
    expect(usualOf([])).toEqual({ usual: null, liked: [] })
    const once = usualOf([[line('latte'), line('cake')]])
    expect(once.usual?.kind).toBe('last')
    expect(ids(once.usual?.lines)).toEqual(['latte', 'cake'])
  })

  it('is what they have at least every other time, the way they had it last', () => {
    const { usual, liked } = usualOf([
      [line('latte', 2_000), line('soup')],
      [line('latte'), line('cake'), line('soup')],
      [line('latte'), line('cake')],
      [line('latte')],
      [line('tea'), line('pie')],
      [line('pie')],
    ])
    expect(usual?.kind).toBe('usual')
    expect(usual?.lines).toEqual([line('latte', 2_000)])
    // Had twice or more, best first.
    expect(liked).toEqual(['soup', 'cake', 'pie'])
  })
})
