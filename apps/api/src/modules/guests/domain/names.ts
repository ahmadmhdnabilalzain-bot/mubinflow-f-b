/**
 * Finding people by name, whichever script it was written in. "Mohammed", "Muhammad" and "محمد" all come down
 * to the same consonants.
 */

/** Lower case, without accents and Arabic vowel marks, with the letters people mix up made one. */
export function normaliseText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}@.]+/gu, ' ')
    .trim()
}

const ARABIC: Record<string, string> = {
  ب: 'b',
  ت: 't',
  ث: 't',
  ج: 'j',
  ح: 'h',
  خ: 'x',
  د: 'd',
  ذ: 'd',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: '$',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: '',
  غ: 'g',
  ف: 'f',
  ق: 'k',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  پ: 'b',
  چ: 'c',
  گ: 'g',
  ڤ: 'f',
  ا: '',
  و: '',
  ي: '',
  ء: '',
} // prettier-ignore
const LATIN_PAIRS: [RegExp, string][] = [
  [/kh/g, 'x'],
  [/sh|ch/g, '$'],
  [/th/g, 't'],
  [/dh/g, 'd'],
  [/gh/g, 'g'],
  [/ph/g, 'f'],
  [/[qc](?=[^h]|$)/g, 'k'],
]

/** The consonants of one word. Empty when there are none. */
export function skeleton(word: string): string {
  let text = normaliseText(word).replace(/[^\p{L}]/gu, '')
  if (/^[a-z]+$/.test(text)) {
    // "ch" and "sh" become one letter before a lone c is read as k.
    for (const [pattern, letter] of LATIN_PAIRS) text = text.replace(pattern, letter)
    text = text
      .replace(/p/g, 'b')
      .replace(/v/g, 'f')
      .replace(/[aeiouwy]/g, '')
  } else {
    text = Array.from(text, (c) => ARABIC[c] ?? c).join('')
  }
  // A final h is silent: Sarah, سارة.
  return text.replace(/h$/, '').replace(/(.)\1+/g, '$1')
}

/** "المنصوري" and "Almansoori" are also found as "منصوري" and "Mansoori". */
const withoutArticle = (word: string) => /^(ال|al|el)(?=\p{L}{3})/u.exec(word)?.[0].length ?? 0

/** The skeletons of every word, and of the whole name without spaces, for "Abdullah" and "عبد الله". */
export function nameSkeletons(name: string): string[] {
  const words = normaliseText(name).split(' ').filter(Boolean)
  const parts = words.flatMap((w) => [skeleton(w), skeleton(w.slice(withoutArticle(w)))])
  if (words.length > 1) parts.push(skeleton(words.join('')))
  return [...new Set(parts.filter((p) => p.length >= 2))]
}

/** Equal for two spellings of one full name. Used to suggest duplicates. */
export function nameKey(name: string): string {
  const key = skeleton(normaliseText(name).replace(/ /g, ''))
  return key.length >= 3 ? key : ''
}

export interface Searchable {
  name: string
  regularNumber: number
  phones: readonly string[]
  email?: string | null | undefined
  companyName?: string | null | undefined
  tags: readonly string[]
}

/** One line holding everything a search looks at. Words are separated by spaces and ^ marks skeletons. */
export function searchText(guest: Searchable): string {
  return ` ${[
    normaliseText(guest.name),
    ...nameSkeletons(guest.name).map((s) => `^${s}`),
    `#${guest.regularNumber}`,
    ...guest.phones.map((p) => p.replace(/\D/g, '')),
    normaliseText(guest.email ?? ''),
    normaliseText(guest.companyName ?? ''),
    ...guest.tags.map(normaliseText),
  ]
    .filter(Boolean)
    .join(' ')} `
}

export type SearchPlan =
  | { kind: 'empty' }
  /** Digits only: a regular number or part of a phone number. */
  | { kind: 'number'; regular: number | null; phone: string | null }
  | { kind: 'words'; words: { text: string; skeleton: string | null }[] }

/** Works out what someone typed into the search box. */
export function planSearch(query: string): SearchPlan {
  const western = query.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) & 0xf)).trim()
  if (!western) return { kind: 'empty' }
  if (/^[#+\d\s().-]+$/.test(western)) {
    const digits = western.replace(/\D/g, '')
    if (!digits) return { kind: 'empty' }
    // 050... is stored as 97150..., so the leading zero is left out of the comparison.
    const phone = digits.replace(/^00971|^971(?=\d{6})|^0/, '')
    return {
      kind: 'number',
      regular: digits.length <= 7 && !western.startsWith('+') ? Number(digits) : null,
      phone: phone.length >= 4 ? phone : null,
    }
  }
  const words = normaliseText(western)
    .split(' ')
    .filter(Boolean)
    .slice(0, 5)
    .map((text) => {
      const s = skeleton(text.slice(withoutArticle(text)))
      return { text, skeleton: s.length >= 2 && text.length >= 3 ? s : null }
    })
  return words.length ? { kind: 'words', words } : { kind: 'empty' }
}
