import type { CheckProblem } from '@mubinflow/contracts'
import { DISHES } from '@mubinflow/dish-library'

/**
 * Hints about names and numbers, for a person to look at before publishing. Never a block and never a change:
 * a computer cannot know which of two spellings a venue means.
 */
export interface NamedDish {
  id: string
  name: string
  nameAr: string | null
  allergens: readonly string[]
  dishNumber?: number | null | undefined
}

const plain = (name: string) =>
  name
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Vowel marks, the shapes of alef and the article make no difference to what a guest reads. */
const plainAr = (name: string) =>
  plain(
    name
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي'),
  ).replace(/(^| )ال(?=\p{L}{2})/gu, '$1')

const wordsOf = (name: string) => plain(name).split(' ').filter(Boolean)

/** Words of dishes that are written more than one way. One menu should keep to one. */
const SPELLINGS = [
  ['hummus', 'hommos', 'humus', 'houmous', 'hommus'],
  ['shawarma', 'shawerma', 'shwarma', 'shawurma'],
  ['falafel', 'felafel'],
  ['tabbouleh', 'tabouleh', 'tabbouli', 'tabouli'],
  ['fattoush', 'fatoush', 'fattouch'],
  ['kunafa', 'knafeh', 'kunafeh', 'konafa', 'kunafah'],
  ['moutabal', 'mutabbal', 'mutabal', 'mtabbal', 'moutabbal'],
  ['labneh', 'labaneh', 'labnah', 'labna'],
  ['manakish', 'manakeesh', 'manaqish', 'manaeesh'],
  ['biryani', 'biriyani', 'briyani'],
  ['machboos', 'majboos', 'machbous', 'majbous'],
  ['karak', 'karack'],
  ['halloumi', 'haloumi', 'halumi'],
  ['muhammara', 'mouhammara', 'muhamara'],
  ['kebab', 'kabab', 'kebap'],
  ['luqaimat', 'lgeimat', 'logaimat', 'luqeimat'],
  ['balaleet', 'balalit'],
  ['harees', 'hareis', 'harise'],
  ['chapati', 'chapathi', 'chabati'],
  ['paratha', 'parotta', 'porotta'],
]

/** Seen on printed menus, and what was meant. */
const SLIPS: Record<string, string> = {
  choises: 'choices',
  alty: 'salty',
  ceaser: 'caesar',
  ceasar: 'caesar',
  sandwhich: 'sandwich',
  expresso: 'espresso',
  capuccino: 'cappuccino',
  cappucino: 'cappuccino',
  brocoli: 'broccoli',
  chiken: 'chicken',
  chocolat: 'chocolate',
}

const EVERYDAY = [
  'salted',
  'grilled',
  'fried',
  'roasted',
  'steamed',
  'smoked',
  'crispy',
  'chicken',
  'cheese',
  'chocolate',
  'vanilla',
  'strawberry',
  'mushroom',
  'vegetable',
  'breakfast',
  'platter',
  'burger',
  'sandwich',
  'caesar',
  'choice',
  'choices',
  'salty',
  'espresso',
  'cappuccino',
  'broccoli',
  'avocado',
  'lemonade',
  'dessert',
  'special',
  'traditional',
  'family',
]

const variants = new Set(SPELLINGS.flat())
const known = new Set([...DISHES.flatMap((d) => wordsOf(d.name)), ...EVERYDAY])

/** One letter added, left out, changed or swapped with its neighbour. */
function oneSlip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i)
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1)
  const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
  return swapped || a.slice(i + 1) === b.slice(i + 1)
}

function meant(word: string): string | null {
  if (SLIPS[word]) return SLIPS[word]
  // Short words are too close to each other to tell a slip from another word.
  if (word.length < 6 || known.has(word) || variants.has(word) || /\d/.test(word)) return null
  for (const other of known) {
    if (other.length < 6 || `${word}s` === other || `${other}s` === word) continue
    if (oneSlip(word, other)) return other
  }
  return null
}

const libraryAr = new Map(DISHES.map((d) => [plain(d.name), plainAr(d.nameAr)]))
const libraryByAr = new Map(DISHES.map((d) => [plainAr(d.nameAr), d.name]))

const sameAllergens = (a: NamedDish, b: NamedDish) =>
  [...a.allergens].sort().join() === [...b.allergens].sort().join()

export function nameHints(dishes: readonly NamedDish[]): CheckProblem[] {
  const unique = [...new Map(dishes.map((d) => [d.id, d])).values()]
  const found: CheckProblem[] = []
  const hint = (dish: NamedDish, code: string, other?: string) =>
    found.push({
      severity: 'warning',
      code,
      kind: 'item',
      id: dish.id,
      name: dish.name,
      nameAr: dish.nameAr,
      date: null,
      ...(other ? { other } : {}),
    })

  const byName = new Map<string, NamedDish>()
  const byArabic = new Map<string, NamedDish>()
  const byNumber = new Map<number, NamedDish>()
  const spelled = new Map<number, { word: string; dish: NamedDish }>()
  let last = 0
  const numbered = unique.filter((d) => d.dishNumber != null).length

  for (const dish of unique) {
    // Somebody with an allergy is the one a mistaken name hurts: those hints say so and come first.
    const shared = (code: string, first: NamedDish, other: string) =>
      hint(dish, sameAllergens(dish, first) ? code : `${code}_allergens`, other)
    const name = plain(dish.name)
    const arabic = plainAr(dish.nameAr ?? '')
    const twin = byName.get(name)
    if (twin) shared('name_shared', twin, twin.name)
    else if (name) byName.set(name, dish)
    const twinAr = byArabic.get(arabic)
    // Two dishes that share both names were told once already.
    if (twinAr && twinAr !== twin) shared('name_ar_shared', twinAr, twinAr.name)
    else if (arabic && !twinAr) byArabic.set(arabic, dish)

    const expected = libraryAr.get(name)
    const belongs = libraryByAr.get(arabic)
    if (expected && arabic && expected !== arabic && belongs && plain(belongs) !== name) {
      hint(dish, 'name_not_fitting', belongs)
    }

    for (const word of wordsOf(dish.name)) {
      const right = meant(word)
      if (right) {
        hint(dish, 'misspelled', `${word} → ${right}`)
        break
      }
    }
    for (const word of wordsOf(dish.name)) {
      const group = SPELLINGS.findIndex((g) => g.includes(word))
      if (group < 0) continue
      const before = spelled.get(group)
      if (!before) spelled.set(group, { word, dish })
      else if (before.word !== word) hint(dish, 'spelled_two_ways', `${before.word} / ${word}`)
    }

    if (dish.dishNumber != null) {
      const holder = byNumber.get(dish.dishNumber)
      if (holder) hint(dish, 'number_repeated', holder.name)
      else byNumber.set(dish.dishNumber, dish)
      if (!holder && dish.dishNumber < last) hint(dish, 'number_out_of_order')
      last = dish.dishNumber
    } else if (numbered * 2 > unique.length) {
      hint(dish, 'number_missing')
    }
  }
  return found.sort((a, b) => Number(b.code.endsWith('_allergens')) - Number(a.code.endsWith('_allergens')))
}
