/** Finding a dish as fast as it can be typed: by any part of its name, by the first letters of its words, or by its number. */

export interface Findable {
  id: string
  name: string
  nameAr: string | null
  /** What a scanner reads, or the short number the venue gave the dish. */
  barcode?: string | null | undefined
  /** The number guests order by. */
  dishNumber?: number | undefined
}

/** Capitals, vowel marks and the ways of writing alef make no difference. Arabic digits count as digits. */
export const fold = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .trim()

/** The Arabic "the" is not a first letter anybody types. */
const wordsOf = (name: string) =>
  fold(name)
    .split(/\s+/)
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))

/** How good a match, lower is better; null is none. */
function rank(item: Findable, needle: string): number | null {
  const number = item.barcode ? fold(item.barcode) : ''
  if ((number && number === needle) || String(item.dishNumber) === needle) return 0
  const names = [item.name, item.nameAr ?? ''].filter(Boolean)
  const typed = needle.split(/\s+/).map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
  // "fl wh" finds a flat white: each thing typed begins a word, in order.
  const begins = names.some((name) => {
    const words = wordsOf(name)
    let from = 0
    return typed.every((part) => {
      const at = words.findIndex((w, i) => i >= from && w.startsWith(part))
      from = at + 1
      return at >= 0
    })
  })
  if (begins) return 1
  // "fw" too.
  const initials = names.some((name) =>
    wordsOf(name)
      .map((w) => w[0])
      .join('')
      .startsWith(needle),
  )
  if (initials && needle.length > 1) return 2
  if (number && /^\d+$/.test(needle) && number.startsWith(needle)) return 3
  return names.some((name) => fold(name).includes(needle)) ? 4 : null
}

/** The dishes that fit what was typed, the best first and otherwise in the order given. */
export function searchDishes<T extends Findable>(items: readonly T[], typed: string): T[] {
  const needle = fold(typed)
  if (!needle) return []
  return items
    .flatMap((item, at) => {
      const score = rank(item, needle)
      return score === null ? [] : [{ item, score, at }]
    })
    .sort((a, b) => a.score - b.score || a.at - b.at)
    .map((found) => found.item)
}
