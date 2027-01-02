import type { Allergen } from '@mubinflow/contracts'
import { plain, readNumber, same } from './parse.ts'

/**
 * Sizes, a choice and extras as people write them in one cell: "Small 18, Large 22", "Side: Rice, Fries +3",
 * "Extra cheese 4, Avocado +6". Commas, semicolons and bars all separate.
 */

/** Arabic and allergens for the answers that come up in every café, whoever typed them. */
const KNOWN: Record<string, { nameAr: string; adds?: Allergen[] }> = {
  milk: { nameAr: 'الحليب' },
  regular: { nameAr: 'عادي' },
  small: { nameAr: 'صغير' },
  medium: { nameAr: 'وسط' },
  large: { nameAr: 'كبير' },
  half: { nameAr: 'نصف' },
  full: { nameAr: 'كامل' },
  'full fat milk': { nameAr: 'حليب كامل الدسم', adds: ['milk'] },
  'low fat milk': { nameAr: 'حليب قليل الدسم', adds: ['milk'] },
  'oat milk': { nameAr: 'حليب الشوفان', adds: ['gluten'] },
  'almond milk': { nameAr: 'حليب اللوز', adds: ['tree_nuts'] },
  'soy milk': { nameAr: 'حليب الصويا', adds: ['soy'] },
}

export const knownAnswer = (name: string) => KNOWN[name.trim().toLowerCase()]

export interface CellOption {
  name: string
  fils: number
}

export interface CellGroup {
  kind: 'size' | 'choice' | 'extra'
  name: string
  nameAr: string
  options: CellOption[]
}

const NAMES = {
  size: ['Size', 'الحجم'],
  choice: ['Choose one', 'اختيار'],
  extra: ['Extras', 'إضافات'],
} as const

/** The options of one cell, or null when it cannot be read. */
export function readOptions(cell: string): CellOption[] | null {
  const parts = cell
    .split(/[,;|،؛]/)
    .map((p) => plain(p))
    .filter(Boolean)
  const options: CellOption[] = []
  for (const part of parts) {
    const found = /^(.*?)\s*(?:[:=]\s*)?\+?\s*(?:aed\s*)?(\d+(?:\.\d{1,2})?)\s*(?:aed|درهم)?$/i.exec(part)
    const name = (found ? found[1] : part)?.trim() ?? ''
    const price = found ? readNumber(found[2]) : 0
    if (!name || name.length > 60 || price === undefined || !(price >= 0) || price > 100_000) return null
    if (options.some((o) => same(o.name) === same(name))) return null
    options.push({ name, fils: Math.round(price * 100) })
  }
  return options.length <= 20 ? options : null
}

export interface ReadGroups {
  groups: CellGroup[]
  /** With sizes, the price of the dish is that of the smallest. */
  basePriceFils: number | null
  /** The column that could not be read. */
  bad: 'sizes' | 'choice' | 'extras' | null
}

export function readGroups(cells: Record<string, string>): ReadGroups {
  const groups: CellGroup[] = []
  let basePriceFils: number | null = null
  for (const [column, kind] of [
    ['sizes', 'size'],
    ['choice', 'choice'],
    ['extras', 'extra'],
  ] as const) {
    let cell = plain(cells[column])
    if (!cell) continue
    let [name, nameAr] = NAMES[kind] as readonly [string, string]
    // "Side: Rice, Fries" names the question. A colon before a price belongs to the option.
    const named = kind === 'choice' ? /^([^:,;|]{1,60}):\s*(?!\+?\d)(.+)$/.exec(cell) : null
    if (named) {
      name = nameAr = (named[1] as string).trim()
      cell = named[2] as string
    }
    const options = readOptions(cell)
    if (!options || (kind === 'size' && (options.length < 2 || options.some((o) => o.fils === 0)))) {
      return { groups: [], basePriceFils: null, bad: column }
    }
    if (kind === 'size') {
      const smallest = Math.min(...options.map((o) => o.fils))
      basePriceFils = smallest
      groups.push({ kind, name, nameAr, options: options.map((o) => ({ ...o, fils: o.fils - smallest })) })
    } else groups.push({ kind, name, nameAr, options })
  }
  return { groups, basePriceFils, bad: null }
}

/** Two dishes that ask the same question with the same answers share it. */
export const signature = (group: { kind: string; name: string; options: readonly CellOption[] }): string =>
  JSON.stringify([group.kind, same(group.name), group.options.map((o) => [same(o.name), o.fils])])
