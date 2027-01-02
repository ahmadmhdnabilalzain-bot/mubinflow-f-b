import { mentionsAllergy } from './allergy-words.ts'

/**
 * Reads an order typed or spoken in English or Arabic against the menu, such as "two lattes, one without sugar, and a
 * shawarma". It only proposes: a dish is taken when its whole name was said, anything less is asked about, words it
 * cannot place are handed back unused, and nothing about an allergy is ever acted on.
 */

export interface WordsOption {
  id: string
  name: string
  nameAr: string | null
}

export interface WordsDish {
  id: string
  name: string
  nameAr: string | null
  options: readonly WordsOption[]
}

export interface ReadLine {
  dishId: string
  /** Whole portions. */
  qty: number
  optionIds: string[]
}

export interface ReadOrder {
  lines: ReadLine[]
  /** Part of a name was said: a person picks the dish, or none. */
  asks: { said: string; qty: number; dishIds: string[] }[]
  /** Words nothing was done with, and the dish they were said after. */
  unread: { said: string; dishId: string | null }[]
  /** Something was said about an allergy: a person must ask the guest. */
  allergy: boolean
}

const NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  واحد: 1,
  واحده: 1,
  وحده: 1,
  اثنين: 2,
  اثنان: 2,
  ثنتين: 2,
  اتنين: 2,
  ثلاثه: 3,
  ثلاث: 3,
  اربعه: 4,
  اربع: 4,
  خمسه: 5,
  خمس: 5,
  سته: 6,
  ست: 6,
  سبعه: 7,
  سبع: 7,
  ثمانيه: 8,
  ثمان: 8,
  تسعه: 9,
  تسع: 9,
  عشره: 10,
  عشر: 10,
}
/** Polite and joining words that ask for nothing. */
const FILLER = new Set(
  'and plus also then please with of the x for me us i want would like have get can may و مع من لو سمحت ابي ابغي اريد عطني اعطني ممكن بعد كمان ايضا'.split(
    ' ',
  ),
)
const WITHOUT = new Set(['without', 'no', 'hold', 'بدون', 'بلا'])

/** One spelling for what is written several ways, Latin digits, and punctuation kept as a pause. */
export function wordsOf(text: string): string[] {
  return (
    text
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[,،;؛.\n+&]+/g, ' | ')
      .replace(/(\d)\s*[x×](?=\s|\D)/g, '$1 ')
      .match(/\||[\p{L}\p{N}]+/gu) ?? []
  )
}

/** Whether a said word is this word of a name: also in the plural, and in Arabic with "the" or "and" joined on. */
function same(said: string, name: string): boolean {
  if (said === name || said === `${name}s` || said === `${name}es`) return true
  const bare = (w: string) => w.replace(/^و?ال/, '').replace(/^و(?=..)/, '')
  return /\p{Script=Arabic}/u.test(name) && bare(said) === bare(name)
}

/** Two of something in one Arabic word: شاورمتين is two of شاورما or شاورمه. */
const isPair = (said: string, name: string) =>
  /\p{Script=Arabic}/u.test(name) && (said === `${name}ين` || said === `${name.replace(/[هاة]$/, '')}تين`)

interface Named<T> {
  thing: T
  words: string[]
}

const namesOf = <T extends { name: string; nameAr: string | null }>(things: readonly T[]): Named<T>[] =>
  things.flatMap((thing) =>
    [thing.name, thing.nameAr ?? ''].flatMap((name) => {
      const words = wordsOf(name).filter((w) => w !== '|')
      return words.length ? [{ thing, words }] : []
    }),
  )

/** The longest full name that starts here. */
function fullName<T>(said: readonly string[], at: number, names: readonly Named<T>[]) {
  let best: { thing: T; length: number; pair: boolean } | null = null
  for (const { thing, words } of names) {
    const pair = words.length === 1 && isPair(said[at] ?? '', words[0] as string)
    const fits = pair || words.every((word, i) => same(said[at + i] ?? '', word))
    if (fits && (!best || words.length > best.length)) best = { thing, length: words.length, pair }
  }
  return best
}

/** Dishes whose name holds the words said here, when no whole name was said. */
function partName(said: readonly string[], at: number, names: readonly Named<WordsDish>[]) {
  let length = 0
  let found: WordsDish[] = []
  for (let take = 1; take <= 4 && at + take <= said.length; take++) {
    const phrase = said.slice(at, at + take)
    const word = phrase.at(-1) as string
    if (word === '|' || FILLER.has(word) || word in NUMBERS) break
    const holds = names.filter(({ words }) =>
      phrase.every((p) => words.some((w) => w.length > 2 && same(p, w))),
    )
    if (holds.length === 0) break
    length = take
    found = [...new Map(holds.map((h) => [h.thing.id, h.thing])).values()]
  }
  return length ? { dishes: found, length } : null
}

const numberOf = (word: string): number | null => {
  const named = NUMBERS[word] ?? NUMBERS[word.replace(/^و/, '')]
  if (named) return named
  return /^\d{1,2}$/.test(word) && Number(word) > 0 ? Number(word) : null
}

/** An option said here: by its whole name, or "without sugar" for an option called "no sugar". */
function optionHere(said: readonly string[], at: number, options: readonly WordsOption[]) {
  const names = namesOf(options)
  const full = fullName(said, at, names)
  if (full) return { option: full.thing, length: full.length }
  if (!WITHOUT.has(said[at] ?? '')) return null
  const leftOut = names.filter((n) => WITHOUT.has(n.words[0] as string))
  const found = leftOut.find((n) => n.words.slice(1).every((w, i) => same(said[at + 1 + i] ?? '', w)))
  return found ? { option: found.thing, length: found.words.length } : null
}

export function readOrder(text: string, dishes: readonly WordsDish[]): ReadOrder {
  const said = wordsOf(text)
  const names = namesOf(dishes)
  const read: ReadOrder = { lines: [], asks: [], unread: [], allergy: false }
  let qty: number | null = null
  /** The line that words following a dish belong to. */
  let current: ReadLine | null = null
  let leftover: string[] = []

  const flush = () => {
    if (leftover.length === 0) return
    const words = leftover.join(' ')
    leftover = []
    if (mentionsAllergy(words) || /حساسي|تحسس|allerg/.test(words)) read.allergy = true
    read.unread.push({ said: words, dishId: current?.dishId ?? null })
  }
  /** "one without sugar": that many of the portions just named get it, the rest stay as they were. */
  const splitOff = (count: number): ReadLine | null => {
    if (!current || count >= current.qty) return current
    current.qty -= count
    const part = { ...current, qty: count, optionIds: [...current.optionIds] }
    read.lines.push(part)
    return part
  }

  // Said anywhere, an allergy is said: the word may stand in a sentence that also orders.
  if (/allerg|intoleran|coeliac|celiac|حساسي|تحسس/i.test(said.join(' '))) read.allergy = true

  for (let i = 0; i < said.length; ) {
    const word = said[i] as string
    if (word === '|') {
      flush()
      i += 1
      continue
    }
    const dish = fullName(said, i, names)
    if (dish) {
      flush()
      current = { dishId: dish.thing.id, qty: (qty ?? 1) * (dish.pair ? 2 : 1), optionIds: [] }
      read.lines.push(current)
      qty = null
      i += dish.length
      continue
    }
    const count = numberOf(word)
    if (count !== null) {
      flush()
      qty = count
      i += 1
      continue
    }
    const options = current ? (dishes.find((d) => d.id === current?.dishId)?.options ?? []) : []
    const option = optionHere(said, i, options)
    if (option && current) {
      flush()
      const line: ReadLine | null = qty === null ? current : splitOff(qty)
      if (line && !line.optionIds.includes(option.option.id)) line.optionIds.push(option.option.id)
      current = line
      qty = null
      i += option.length
      continue
    }
    if (FILLER.has(word) || (word.startsWith('و') && FILLER.has(word.slice(1)))) {
      i += 1
      continue
    }
    const part = partName(said, i, names)
    if (part) {
      flush()
      const words = said.slice(i, i + part.length).join(' ')
      read.asks.push({ said: words, qty: qty ?? 1, dishIds: part.dishes.map((d) => d.id) })
      // Words after a dish that is still a question belong to no line.
      current = null
      qty = null
      i += part.length
      continue
    }
    // A number that led to nothing known stays with the words, so that "one without sugar" reads as it was said.
    if (qty !== null && leftover.length === 0) leftover.push(said[i - 1] as string)
    qty = null
    leftover.push(word)
    i += 1
  }
  flush()
  return read
}
