import type { CardArea, CardScheme } from '@mubinflow/contracts'

/** The card as a company or a card machine told it, in our words. Never anything of the card itself. */
export interface CardSeen {
  scheme: CardScheme | null
  /** domestic: issued in the UAE. Null: the company did not say. */
  area: CardArea | null
}

const SCHEMES: [RegExp, CardScheme][] = [
  [/^visa/, 'visa'],
  [/^(master|mc$)/, 'mastercard'],
  [/^(amex|americanexpress)/, 'amex'],
  [/^jaywan/, 'jaywan'],
  [/^(unionpay|chinaunionpay|cup$)/, 'unionpay'],
  [/^diners/, 'diners'],
  [/^jcb/, 'jcb'],
  [/^discover/, 'discover'],
  [/^mada/, 'mada'],
]
const UAE = ['ae', 'are', 'unitedarabemirates', '784']

/**
 * Reads a company's words for a card. A way of paying that is no card, and a word we do not know as one of the
 * schemes, are "other" only when `brand` is certainly a card brand; nothing said is null, never a guess.
 */
export function cardSeen(brand: unknown, country?: unknown): CardSeen | undefined {
  const plain = (text: unknown) =>
    typeof text === 'string' || typeof text === 'number'
      ? String(text)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      : ''
  const word = plain(brand)
  const land = plain(country)
  if (!word && !land) return undefined
  const scheme = word ? (SCHEMES.find(([pattern]) => pattern.test(word))?.[1] ?? 'other') : null
  // Only a country code or the name: anything else is not taken for "abroad".
  const area = UAE.includes(land) ? 'domestic' : /^([a-z]{2,3}|\d{3})$/.test(land) ? 'international' : null
  return { scheme, area }
}
