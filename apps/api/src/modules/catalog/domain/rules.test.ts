import { describe, expect, it } from 'vitest'
import { endOfBusinessDay, portions, stateOf } from './availability.ts'
import { newPrice } from './bulk.ts'
import { type BranchFacts, checkMenu, type ItemFacts, type MenuFacts } from './checks.ts'
import { readRow } from './import.ts'

const branch: BranchFacts = { id: 'b', emirate: 'DXB', insideHotel: false, alcoholLicensed: false }
const item: ItemFacts = {
  id: 'i',
  name: 'Soup',
  nameAr: 'شوربة',
  type: 'food',
  soldBy: 'portion',
  priceFils: 2_000,
  description: null,
  descriptionAr: null,
  imageFileId: 'p',
  allergens: [],
  allergensConfirmed: true,
  containsAlcohol: false,
  containsPork: false,
  calories: null,
  diets: [],
  notInBranches: [],
  groups: [],
  comboSteps: [],
}
const menu = (items: ItemFacts[], branches = [branch]): MenuFacts => ({
  id: 'm',
  name: 'Main',
  nameAr: 'الرئيسية',
  branches,
  sections: [{ id: 's', name: 'All', nameAr: 'الكل', items }],
})
const codes = (m: MenuFacts, day = '2027-01-01') => checkMenu(m, day).map((p) => `${p.severity}:${p.code}`)

describe('publishing checks', () => {
  it('passes a complete Dubai menu', () => {
    expect(codes(menu([item]))).toEqual([])
  })

  it('wants Arabic on names and options and checked allergens', () => {
    const bad = {
      ...item,
      nameAr: 'Soup',
      allergensConfirmed: false,
      groups: [{ id: 'g', name: 'Size', nameAr: null, options: [] }],
    }
    expect(codes(menu([bad]))).toEqual([
      'error:missing_arabic_name',
      'error:allergens_not_checked',
      'error:missing_arabic_option',
    ])
  })

  it('refuses to call a dish halal when it has pork or alcohol in it', () => {
    for (const claim of [{ containsPork: true }, { containsAlcohol: true }]) {
      expect(codes(menu([{ ...item, ...claim, diets: ['halal'] }]))).toContain(
        'error:diet_contradicts_allergens',
      )
    }
    expect(codes(menu([{ ...item, diets: ['halal'] }]))).toEqual([])
  })

  it.each([
    ['gluten_free', 'gluten'],
    ['dairy_free', 'milk'],
    ['vegan', 'eggs'],
    ['vegetarian', 'crustaceans'],
  ])('refuses to call a dish %s when it contains %s', (diet, allergen) => {
    expect(codes(menu([{ ...item, diets: [diet], allergens: [allergen] }]))).toEqual([
      'error:diet_contradicts_allergens',
    ])
    expect(codes(menu([{ ...item, diets: [diet], allergens: ['sesame'] }]))).toEqual([])
  })

  it('warns Abu Dhabi about calories before June 2027 and refuses after', () => {
    const abuDhabi = menu([item], [{ ...branch, emirate: 'AUH' }])
    expect(checkMenu(abuDhabi, '2027-05-31')).toMatchObject([
      { code: 'calories_soon', severity: 'warning', date: '2027-06-01' },
    ])
    expect(codes(abuDhabi, '2027-06-01')).toEqual(['error:missing_calories'])
  })

  it('refuses alcohol in Sharjah and without a licence, unless the item is not sold there', () => {
    const wine = { ...item, type: 'alcohol' }
    const sharjah = { ...branch, id: 'shj', emirate: 'SHJ' as const }
    expect(codes(menu([wine], [sharjah]))).toEqual(['error:alcohol_not_allowed'])
    expect(codes(menu([wine]))).toEqual(['error:alcohol_unlicensed'])
    const licensed = { ...branch, alcoholLicensed: true }
    expect(codes(menu([{ ...wine, notInBranches: ['shj'] }], [licensed, sharjah]))).toEqual([])
  })

  it('warns when pork is mixed with other dishes in Dubai', () => {
    const pork = { ...item, id: 'p', name: 'Pork ribs', nameAr: 'ضلوع', containsPork: true }
    expect(codes(menu([item, pork]))).toEqual(['error:pork_not_apart'])
  })
})

describe('availability', () => {
  const at = new Date('2027-01-01T22:30:00+04:00')
  it('ends "today" when the business day closes, also past midnight', () => {
    expect(endOfBusinessDay(at, 4)).toBe('2027-01-02T00:00:00.000Z')
    expect(endOfBusinessDay(new Date('2027-01-02T01:00:00+04:00'), 4)).toBe('2027-01-02T00:00:00.000Z')
    expect(endOfBusinessDay(at, 0)).toBe('2027-01-01T20:00:00.000Z')
  })

  it('lets a hand switch and stock each have their say', () => {
    const counting = { soldOut: false, remaining: 3, until: null }
    expect(stateOf(counting, false, at)).toMatchObject({ status: 'counting', remaining: 3 })
    expect(stateOf(counting, true, at)).toMatchObject({ status: 'sold_out', byStock: true })
    expect(stateOf({ ...counting, remaining: 0 }, false, at)).toMatchObject({ status: 'sold_out' })
    const over = { soldOut: true, remaining: null, until: at.toISOString() }
    expect(stateOf(over, false, at).status).toBe('available')
    expect(portions(1_500)).toBe(2)
  })
})

describe('bulk prices', () => {
  it('raises by percent and rounds to a coin', () => {
    expect(newPrice(4_500, { kind: 'percent', value: 700, roundToFils: 25 })).toBe(4_825)
    expect(newPrice(4_500, { kind: 'percent', value: -1_000, roundToFils: 100 })).toBe(4_100)
    expect(newPrice(30, { kind: 'amount', value: -20, roundToFils: 100 })).toBe(100)
    expect(newPrice(500, { kind: 'amount', value: -900, roundToFils: 1 })).toBe(0)
  })
})

describe('reading a spreadsheet row', () => {
  it('reads values as owners type them and leaves empty cells alone', () => {
    const read = readRow({
      name: ' Kunafa ',
      price: 'AED 1,250.5',
      allergens: 'Milk، tree nuts',
      containsPork: 'لا',
      description: '',
    })
    expect(read).toEqual({
      values: { name: 'Kunafa', priceFils: 125_050, allergens: ['milk', 'tree_nuts'], containsPork: false },
      problems: [],
    })
  })

  it('names the column of each cell it cannot read', () => {
    const read = readRow({ price: '12.345', type: 'sandwich', calories: '-4', containsAlcohol: 'maybe' })
    expect(read.problems.map((p) => `${p.field}:${p.code}`).sort()).toEqual([
      'calories:not_a_number',
      'containsAlcohol:yes_or_no',
      'price:not_a_price',
      'type:unknown_value',
    ])
  })
})
