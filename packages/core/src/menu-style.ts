/**
 * How one venue writes its menu: the price, the letters beside a dish and the note at the foot. Guests' phones and
 * paper both read it from here, so that they cannot differ.
 */
export const PRICE_STYLES = ['decimals', 'aed', 'number'] as const
export type PriceStyle = (typeof PRICE_STYLES)[number]

/** "AED 48.00", "AED 48" or "48". Fils are never dropped. */
export function menuPrice(fils: number, style: PriceStyle, lang: 'en' | 'ar' = 'en'): string {
  const plain = style !== 'decimals' && fils % 100 === 0 ? String(fils / 100) : (fils / 100).toFixed(2)
  if (style === 'number') return plain
  return lang === 'ar' ? `${plain} د.إ` : `AED ${plain}`
}

export const MENU_SIGNS = [
  'vegetarian',
  'vegan',
  'gluten_free',
  'dairy_free',
  'nuts',
  'spicy',
  'alcohol',
  'pork',
] as const
export type MenuSign = (typeof MENU_SIGNS)[number]

/** What the law wants marked: a venue may choose the letter, not whether it shows. */
export const LAW_SIGNS: readonly MenuSign[] = ['alcohol', 'pork']

export const DEFAULT_LETTERS: Record<MenuSign, string> = {
  vegetarian: 'V',
  vegan: 'VG',
  gluten_free: 'GF',
  dairy_free: 'DF',
  nuts: 'N',
  spicy: 'S',
  alcohol: 'A',
  pork: 'P',
}

export interface SignChoice {
  sign: MenuSign
  letter: string
}

export interface MarkedDish {
  diets: readonly string[]
  allergens: readonly string[]
  containsAlcohol: boolean
  containsPork: boolean
}

const holds = (dish: MarkedDish, sign: MenuSign): boolean => {
  if (sign === 'alcohol') return dish.containsAlcohol
  if (sign === 'pork') return dish.containsPork
  if (sign === 'nuts') return dish.allergens.some((a) => a === 'tree_nuts' || a === 'peanuts')
  return dish.diets.includes(sign)
}

/** The signs that show: those the venue switched on, and the ones the law wants whatever it did. */
export function shownSigns(chosen: readonly SignChoice[]): SignChoice[] {
  return MENU_SIGNS.flatMap((sign) => {
    const own = chosen.find((c) => c.sign === sign)
    if (own) return [own]
    return LAW_SIGNS.includes(sign) ? [{ sign, letter: DEFAULT_LETTERS[sign] }] : []
  })
}

export const signsOf = (dish: MarkedDish, chosen: readonly SignChoice[]): SignChoice[] =>
  shownSigns(chosen).filter((c) => holds(dish, c.sign))

/** One legend for the foot: only signs that some dish on this menu carries. */
export const legendOf = (dishes: readonly MarkedDish[], chosen: readonly SignChoice[]): SignChoice[] =>
  shownSigns(chosen).filter((c) => dishes.some((d) => holds(d, c.sign)))
