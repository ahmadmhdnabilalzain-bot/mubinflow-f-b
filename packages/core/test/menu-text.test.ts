import { describe, expect, it } from 'vitest'
import { readMenuText } from '../src/index.ts'

const read = (text: string) => readMenuText(text).map((r) => [r.section, r.name, r.nameAr, r.price])

describe('a menu read from text', () => {
  it('takes sections, dishes and prices as a printed menu writes them', () => {
    expect(
      read(`
STARTERS
Hummus ............ AED 18
Fattoush  22.50

Mains:
Chicken machboos مجبوس دجاج 42 Dhs
`),
    ).toEqual([
      ['STARTERS', 'Hummus', '', '18'],
      ['STARTERS', 'Fattoush', '', '22.50'],
      ['Mains', 'Chicken machboos', 'مجبوس دجاج', '42'],
    ])
  })

  it('keeps the words under a dish as its description and an Arabic line as its name', () => {
    const [dish] = readMenuText('Lentil soup 20\nشوربة عدس\nRed lentils, cumin and lemon')
    expect(dish).toMatchObject({
      name: 'Lentil soup',
      nameAr: 'شوربة عدس',
      description: 'Red lentils, cumin and lemon',
    })
  })

  it('reads Arabic digits', () => {
    expect(read('شاي كرك ٣٫٥٠ درهم')).toEqual([['', 'شاي كرك', 'شاي كرك', '3.50']])
  })

  it('finds nothing in nothing', () => {
    expect(readMenuText('\n  \n')).toEqual([])
  })
})
