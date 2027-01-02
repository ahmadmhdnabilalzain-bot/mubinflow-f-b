import { describe, expect, it } from 'vitest'
import { handoverParts } from './handover.ts'

describe('a handover', () => {
  it('keeps what was written and nothing else', () => {
    expect(handoverParts({ broke: '  Ice machine  ', ranOut: '   ', unhappy: null })).toEqual({
      broke: 'Ice machine',
      ranOut: null,
      unhappy: null,
      other: null,
    })
  })
})
