import { describe, expect, it } from 'vitest'
import {
  bySubgroup,
  clockWords,
  dayWords,
  drinkLine,
  feeSentence,
  notServedYet,
  priceGrid,
} from './menu-layout.ts'

const size = (name: string, priceFils: number) => ({ name, nameAr: null, priceFils })

describe('one price grid for a section', () => {
  it('makes a column of every size and leaves empty places where a dish has none', () => {
    const grid = priceGrid([
      { id: 'wine', sizes: [size('150 ml', 4_000), size('Bottle', 18_000)] },
      { id: 'sake', sizes: [size('150 ml', 3_000), size('300 ml', 5_500), size('bottle', 22_000)] },
      { id: 'water', sizes: [] },
    ])
    expect(grid?.columns.map((c) => c.name)).toEqual(['150 ml', '300 ml', 'bottle'])
    expect(grid?.rows.get('wine')).toEqual([4_000, null, 18_000])
    expect(grid?.rows.get('sake')).toEqual([3_000, 5_500, 22_000])
    expect(grid?.rows.has('water')).toBe(false)
  })
  it('is nothing when no dish has sizes', () => {
    expect(priceGrid([{ id: 'a', sizes: [] }])).toBeNull()
  })
})

describe('the sentence about fees and VAT', () => {
  const fees = {
    vatBp: 500,
    serviceChargeBp: 0,
    municipalityFeeBp: 700,
    priceBasis: 'all_inclusive',
  } as const
  it('says what the price includes', () => {
    expect(feeSentence(fees, 'en')).toBe('All prices are in AED and include 7% municipality fee and 5% VAT.')
    expect(feeSentence(fees, 'ar')).toBe(
      'جميع الأسعار بالدرهم الإماراتي وتشمل رسم البلدية 7% وضريبة القيمة المضافة 5%.',
    )
  })
  it('says what is added on top', () => {
    const on = { ...fees, serviceChargeBp: 1_000, priceBasis: 'vat_inclusive' } as const
    expect(feeSentence(on, 'en')).toBe(
      'All prices are in AED and include 5% VAT. 10% service charge and 7% municipality fee will be added.',
    )
  })
  it('says nothing of VAT for a business that charges none', () => {
    expect(feeSentence({ ...fees, vatBp: 0, municipalityFeeBp: 0 }, 'en')).toBe('All prices are in AED.')
  })
})

describe('words for times, days and drinks', () => {
  it('writes them as guests read them', () => {
    expect(clockWords('17:00', 'en')).toBe('5 pm')
    expect(clockWords('00:30', 'en')).toBe('12:30 am')
    expect(dayWords('2027-09-01', '2027-01-02', 'en')).toBe('1 September')
    expect(dayWords('2028-09-01', '2027-01-02', 'en')).toBe('1 September 2028')
    expect(dayWords('2027-09-01', '2027-01-02', 'ar')).toBe('1 سبتمبر')
    expect(drinkLine({ originCountry: 'BE', drinkStyle: 'Wheat beer', abvBp: 490 }, 'en')).toBe(
      'Belgium · Wheat beer · 4.9% ABV',
    )
    expect(drinkLine({}, 'en')).toBe('')
  })
})

describe('served from', () => {
  const now = { day: '2027-01-02', time: '16:59', closingHour: 4 }
  it('holds a dish back until its time and its day', () => {
    expect(notServedYet({ servedFrom: '17:00' }, now)).toBe(true)
    expect(notServedYet({ servedFrom: '17:00' }, { ...now, time: '17:00' })).toBe(false)
    expect(notServedYet({ servedFrom: '17:00' }, { ...now, time: '01:00' })).toBe(false)
    expect(notServedYet({ availableFrom: '2027-09-01' }, now)).toBe(true)
    expect(notServedYet({ availableFrom: '2027-01-02' }, now)).toBe(false)
    expect(notServedYet({}, now)).toBe(false)
  })
})

describe('headings inside a section', () => {
  it('lists what is under none first, each dish once, and skips an empty heading', () => {
    const dishes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const parts = bySubgroup(dishes, [
      { name: 'Hot', itemIds: ['c', 'b'] },
      { name: 'Twice', itemIds: ['b'] },
      { name: 'Gone', itemIds: ['x'] },
    ])
    expect(parts.map((p) => [p.heading?.name ?? null, p.dishes.map((d) => d.id)])).toEqual([
      [null, ['a']],
      ['Hot', ['b', 'c']],
    ])
  })
})
