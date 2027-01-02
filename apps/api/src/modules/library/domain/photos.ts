import { nameFit, words } from '@mubinflow/dish-library'

/** "IMG_2041 Chicken-machboos (2).jpg" is about "chicken machboos". */
export function wordsOfFile(fileName: string): string[] {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ')
  return words(base).filter(
    (w) => !/^\d+$/.test(w) && !/^(img|dsc|photo|image|whatsapp|pxl|صوره|at)$/.test(w),
  )
}

export interface Named {
  id: string
  name: string
  nameAr: string | null
}

/** One word with one slip scores a little over this; a name with a word missing or to spare scores under it. */
const SURE = 0.54
const AHEAD = 0.05

/** How well a file name and a dish name say the same, in either direction so that neither has words to spare. */
function fit(typed: readonly string[], name: string | null): number {
  if (!name) return 0
  const own = words(name)
  if (own.length === 0) return 0
  return (nameFit(typed, name) + nameFit(own, typed.join(' '))) / 2
}

/**
 * The item each file is most clearly a photo of, or null: when nothing fits well, when two fit alike, or when a
 * better file already took the item.
 */
export function matchFiles(fileNames: readonly string[], items: readonly Named[]): (string | null)[] {
  const guesses = fileNames.map((fileName) => {
    const typed = wordsOfFile(fileName)
    if (typed.length === 0) return null
    const ranked = items
      .map((item) => ({ id: item.id, score: Math.max(fit(typed, item.name), fit(typed, item.nameAr)) }))
      .sort((a, b) => b.score - a.score)
    const [first, second] = ranked
    if (!first || first.score < SURE || (second && first.score - second.score < AHEAD)) return null
    return first
  })
  const taken = new Map<string, number>()
  guesses.forEach((guess, at) => {
    if (!guess) return
    const held = taken.get(guess.id)
    if (held === undefined || (guesses[held]?.score ?? 0) < guess.score) taken.set(guess.id, at)
  })
  return guesses.map((guess, at) => (guess && taken.get(guess.id) === at ? guess.id : null))
}
