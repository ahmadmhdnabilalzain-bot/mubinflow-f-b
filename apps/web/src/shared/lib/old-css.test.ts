import { describe, expect, it } from 'vitest'
import { forOldPhones } from './old-css.ts'

describe('the guests’ stylesheet on an old phone', () => {
  it('keeps what is inside a layer, in order, and forgets the layers', () => {
    expect(
      forOldPhones('@layer theme,base;@layer base{a{color:red}}@layer utilities{@media (x){.b{x:"}{"}}}'),
    ).toBe('a{color:red}@media (x){.b{x:"}{"}}')
  })

  it('leaves other rules alone, also with a layer inside a condition', () => {
    expect(forOldPhones('@supports (a:b){@layer base{p{m:0}}}q{n:1}')).toBe('@supports (a:b){p{m:0}}q{n:1}')
  })

  it('gives a height a browser without dvh can read first', () => {
    expect(forOldPhones('body{min-height:100dvh}.s{max-height:92dvh;color:red}')).toBe(
      'body{min-height:100vh;min-height:100dvh}.s{max-height:92vh;max-height:92dvh;color:red}',
    )
  })
})
