import type { ShownDishFacts } from '@mubinflow/contracts'
import { blankToNull } from './shared.ts'

/** The columns of catalog.item that hold what menus say beside a dish. */
export interface FactRow {
  dishNumber: number | null
  serves: number | null
  newUntil: string | null
  servedFrom: string | null
  availableFrom: string | null
  originCountry: string | null
  drinkStyle: string | null
  drinkStyleAr: string | null
  abvBp: number | null
  proteinG: number | null
  raw: boolean
  noDiscounts: boolean
}

type FactInput = { [K in keyof FactRow]?: FactRow[K] | undefined | null }

const FIELDS = [
  'dishNumber',
  'serves',
  'newUntil',
  'servedFrom',
  'availableFrom',
  'originCountry',
  'drinkStyle',
  'drinkStyleAr',
  'abvBp',
  'proteinG',
  'raw',
  'noDiscounts',
] as const satisfies readonly (keyof FactRow)[]

export const factsOf = (row: FactRow): FactRow =>
  Object.fromEntries(FIELDS.map((f) => [f, row[f]])) as unknown as FactRow

/** What to write: a field left out stays as it is. */
export function factColumns(input: FactInput): Partial<FactRow> {
  const given = FIELDS.filter((f) => input[f] !== undefined).map((f) => {
    const value = input[f]
    if (f === 'raw' || f === 'noDiscounts') return [f, value ?? false]
    return [f, typeof value === 'string' ? blankToNull(value) : value]
  })
  return Object.fromEntries(given) as Partial<FactRow>
}

/** Only what was filled in, so that a menu of plain dishes weighs nothing more. */
export function shownFacts(row: FactRow, today: string): ShownDishFacts {
  const shown: Record<string, unknown> = {}
  for (const field of FIELDS) {
    if (field === 'newUntil') continue
    if (row[field] !== null && row[field] !== false) shown[field] = row[field]
  }
  if (row.newUntil !== null && row.newUntil >= today) shown.isNew = true
  // A day that has come is no longer news.
  if (row.availableFrom !== null && row.availableFrom <= today) delete shown.availableFrom
  return shown as ShownDishFacts
}
