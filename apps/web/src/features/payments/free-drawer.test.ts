import { describe, expect, it } from 'vitest'
import { freeDrawer } from './free-drawer.ts'

const bar = { drawer: 'Pool bar', openBy: 'Mansour' }
const till = { drawer: 'Till 1', openBy: null }

describe('the drawer offered for a new shift', () => {
  it('is the one this till used last', () => {
    expect(freeDrawer([bar, till], 'Till 2', 'Till 1')).toBe('Till 2')
  })

  it('is never one somebody else has open', () => {
    expect(freeDrawer([bar, till], 'Pool bar', 'Till 1')).toBe('Till 1')
    expect(freeDrawer([bar], null, 'Till 1')).toBe('Till 1')
  })

  it('is left for the person to name when even the first one is taken', () => {
    expect(freeDrawer([{ drawer: 'Till 1', openBy: 'Mansour' }], 'Till 1', 'Till 1')).toBe('')
  })
})
