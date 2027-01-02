/**
 * What a person who works here wrote to the assistant, in English or Arabic. A price change is read only when the dish
 * and the figure are both plain; anything else is taken as a question about the figures.
 */
import { western } from './chat.ts'

export type OwnerAsk =
  | { kind: 'link'; code: string }
  | { kind: 'unlink' }
  | { kind: 'yes' }
  | { kind: 'no' }
  | { kind: 'help' }
  | { kind: 'price'; mode: 'set' | 'up' | 'down'; dish: string; fils: number }
  | { kind: 'question'; text: string }

const AMOUNT = String.raw`(\d{1,5}(?:\.\d{1,2})?)\s*(?:aed|dhs?|dirhams?|درهم|دراهم)?`

const PATTERNS: [RegExp, 'set' | 'up' | 'down'][] = [
  [new RegExp(String.raw`^(?:set|make|change)\s+(.+?)\s+(?:to|at|=)\s*(?:aed\s*)?${AMOUNT}$`, 'i'), 'set'],
  [new RegExp(String.raw`^(?:raise|increase|put up)\s+(.+?)\s+by\s+(?:aed\s*)?${AMOUNT}$`, 'i'), 'up'],
  [new RegExp(String.raw`^(?:lower|reduce|drop|cut)\s+(.+?)\s+by\s+(?:aed\s*)?${AMOUNT}$`, 'i'), 'down'],
  [new RegExp(String.raw`^(?:خلي|خل|اجعل|غير|حدد)\s+(.+?)\s+(?:إلى|الى|ب|=)\s*${AMOUNT}$`), 'set'],
  [new RegExp(String.raw`^(?:ارفع|زيد|زود)\s+(.+?)\s+(?:بمقدار\s+|ب\s*)?${AMOUNT}$`), 'up'],
  [new RegExp(String.raw`^(?:نزل|خفض|قلل|ارخص)\s+(.+?)\s+(?:بمقدار\s+|ب\s*)?${AMOUNT}$`), 'down'],
]

const dishWords = (said: string) =>
  said
    .replace(/^(?:the\s+price\s+of\s+|price\s+of\s+|the\s+|سعر\s+)/i, '')
    .replace(/(?:'s)?\s+price$/i, '')
    .trim()

export function readOwner(said: string): OwnerAsk {
  const text = western(said)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!؟?]+$/, '')
  const link = /^(?:link|ربط)\s*(\d{8})$/i.exec(text)
  if (link) return { kind: 'link', code: link[1] as string }
  if (/^(unlink|إلغاء الربط|الغاء الربط)$/i.test(text)) return { kind: 'unlink' }
  if (/^(yes|y|confirm|نعم|أكيد|تمام)$/i.test(text)) return { kind: 'yes' }
  if (/^(no|n|cancel|لا|إلغاء|الغاء)$/i.test(text)) return { kind: 'no' }
  if (/^(help|hi|hello|\?|مساعدة|مرحبا|السلام عليكم)$/i.test(text) || !text) return { kind: 'help' }
  // "a dirham" and "two dirhams" are said without a figure.
  const counted = text
    .replace(/\bby (?:a|one) dirham\b/i, 'by 1')
    .replace(/درهمين$/, '2')
    .replace(/(?<!\d )درهم$/, '1')
  for (const [pattern, mode] of PATTERNS) {
    const found = pattern.exec(counted)
    if (!found) continue
    const fils = Math.round(Number(found[2]) * 100)
    const dish = dishWords(found[1] as string)
    if (dish && fils > 0) return { kind: 'price', mode, dish, fils }
  }
  return { kind: 'question', text: said.trim().slice(0, 300) }
}

const spelled = (name: string) =>
  name
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/(^|\s)ال/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

/** The dishes whose whole name was written, in either language. */
export const dishesNamed = <T extends { name: string; nameAr: string | null }>(
  said: string,
  dishes: readonly T[],
) => dishes.filter((d) => [d.name, d.nameAr ?? ''].some((name) => name && spelled(name) === spelled(said)))
