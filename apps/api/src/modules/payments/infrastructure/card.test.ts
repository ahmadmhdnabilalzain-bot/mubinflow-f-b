import { describe, expect, it } from 'vitest'
import { cardSeen } from './card.ts'

describe('the card a company tells of', () => {
  it('is read in any spelling, with whether it is from the UAE', () => {
    expect(cardSeen('VISA', 'AE')).toEqual({ scheme: 'visa', area: 'domestic' })
    expect(cardSeen('MasterCard', 'GBR')).toEqual({ scheme: 'mastercard', area: 'international' })
    expect(cardSeen('AMERICAN_EXPRESS')).toEqual({ scheme: 'amex', area: null })
    expect(cardSeen('Jaywan', 'United Arab Emirates')).toEqual({ scheme: 'jaywan', area: 'domestic' })
    expect(cardSeen('SomethingNew')).toEqual({ scheme: 'other', area: null })
  })

  it('is not guessed', () => {
    expect(cardSeen(undefined, undefined)).toBeUndefined()
    expect(cardSeen(null, 'AE')).toEqual({ scheme: null, area: 'domestic' })
    expect(cardSeen('visa', 'Somewhere far')).toEqual({ scheme: 'visa', area: null })
  })
})
