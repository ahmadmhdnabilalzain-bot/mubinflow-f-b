import { describe, expect, it } from 'vitest'
import { brandColours, brandStyle, contrast, MIN_CONTRAST } from '../src/colour.ts'

describe('brand colours', () => {
  it('keeps a colour that already reads well', () => {
    expect(brandColours('#0e6b56')?.brand).toBe('#0e6b56')
  })

  it('darkens a pale colour until white and page text both read', () => {
    for (const hex of ['#ffff00', '#ffffff', '#7fffd4', '#ff9ecb', '#f97316', '#00aaff', '#808080']) {
      const c = brandColours(hex)
      expect(c, hex).not.toBeNull()
      for (const [a, b] of [
        [c?.brand, '#ffffff'],
        [c?.brand, '#f4f6f4'],
        [c?.brand, c?.brandSoft],
        [c?.brandStrong, '#ffffff'],
        // The page's own ink on the tint.
        ['#13211c', c?.brandSoft],
      ]) {
        expect(contrast(a ?? '', b ?? ''), `${hex}: ${a} on ${b}`).toBeGreaterThanOrEqual(MIN_CONTRAST)
      }
    }
  })

  it('leaves the system colour when there is none or it makes no sense', () => {
    for (const hex of [null, undefined, '', 'red', '#12']) expect(brandStyle(hex)).toEqual({})
  })
})
