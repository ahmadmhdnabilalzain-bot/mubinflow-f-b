/** Making words comparable: how people type differs from how menus are written, in both languages. */

const ARABIC_FORMS: Record<string, string> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ى: 'ي',
  ة: 'ه',
  ؤ: 'و',
  ئ: 'ي',
}

export function normalize(text: string): string {
  return (
    text
      .normalize('NFKD')
      // Accents on Latin letters, and the short vowels and stretching mark of Arabic.
      .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
      .replace(/[أإآٱىةؤئ]/g, (c) => ARABIC_FORMS[c] ?? c)
      .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  )
}

/** Words without the Arabic "the", so that الدجاج and دجاج are the same word. */
export function words(text: string): string[] {
  return normalize(text)
    .split(' ')
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .filter(Boolean)
}

/** Edits between two words, counting two swapped letters as one. Stops caring above max. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let before: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1
      let cost = Math.min(
        (previous[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (previous[j - 1] as number) + same,
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, (before[j - 2] as number) + 1)
      }
      row.push(cost)
    }
    before = previous
    previous = row
  }
  return previous[b.length] as number
}

/** How many mistakes a word of this length is forgiven. */
export const forgiven = (word: string) => (word.length <= 2 ? 0 : word.length <= 5 ? 1 : 2)

/** How well what was typed fits one word of a name: 1 is the word itself, 0 not at all. */
export function wordFit(typed: string, word: string): number {
  if (typed === word) return 1
  if (word.startsWith(typed)) return 0.9
  if (typed.length >= 3 && word.includes(typed)) return 0.7
  const max = forgiven(typed)
  if (max === 0) return 0
  // A whole word with mistakes, or the beginning of a longer one still being typed.
  const whole = editDistance(typed, word, max)
  const start = word.length > typed.length ? editDistance(typed, word.slice(0, typed.length), max) : max + 1
  const best = Math.min(whole, start + 0.5)
  return best <= max ? 0.65 - 0.1 * best : 0
}

/** How well what was typed fits a whole name. Every typed word has to be found. */
export function nameFit(typed: readonly string[], name: string): number {
  const own = words(name)
  if (typed.length === 0 || own.length === 0) return 0
  let sum = 0
  for (const word of typed) {
    const best = Math.max(...own.map((w) => wordFit(word, w)))
    if (best === 0) {
      // "flatwhite" for "flat white".
      const joined = wordFit(typed.join(''), own.join(''))
      return joined >= 0.5 ? joined * 0.95 : 0
    }
    sum += best
  }
  const fit = sum / typed.length
  // A name that is nothing but what was typed comes before one that only contains it.
  return own.join(' ') === typed.join(' ') ? fit + 0.2 : own[0]?.startsWith(typed[0] ?? '') ? fit + 0.05 : fit
}
