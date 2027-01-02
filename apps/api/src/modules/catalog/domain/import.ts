import {
  ALLERGENS,
  type Allergen,
  DIETS,
  type Diet,
  FoodTag,
  type ImportField,
  ITEM_TYPES,
  type ItemType,
  PREP_AREAS,
  type PrepArea,
  type SoldBy,
} from '@mubinflow/contracts'
import { type Fils, parseAed, plainDecimal } from '@mubinflow/core'

export interface ImportValues {
  section?: string
  sectionAr?: string
  name?: string
  nameAr?: string
  description?: string
  descriptionAr?: string
  priceFils?: Fils
  type?: ItemType
  soldBy?: SoldBy
  prepArea?: PrepArea
  allergens?: Allergen[]
  allergensConfirmed?: boolean
  diets?: Diet[]
  tags?: string[]
  containsAlcohol?: boolean
  containsPork?: boolean
  minAge?: number
  calories?: number
  prepMinutes?: number
  barcode?: string
  sku?: string
}

export interface ImportProblem {
  field: ImportField | null
  code: string
}

const YES = ['yes', 'y', 'true', '1', 'نعم']
const NO = ['no', 'n', 'false', '0', 'لا']
const code = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
const list = (text: string) =>
  text
    .split(/[,;،]/)
    .map(code)
    .filter((part) => part && part !== 'none')

/**
 * One spreadsheet row into values. An empty cell says nothing, so an update never wipes what is there.
 * Every cell that cannot be read is reported with its column.
 */
export function readRow(row: Partial<Record<ImportField, string>>): {
  values: ImportValues
  problems: ImportProblem[]
} {
  const values: ImportValues = {}
  const problems: ImportProblem[] = []
  const bad = (field: ImportField, problem: string) => problems.push({ field, code: problem })
  const cell = (field: ImportField) => row[field]?.trim() ?? ''

  const text = (
    field: 'section' | 'sectionAr' | 'name' | 'nameAr' | 'barcode' | 'sku' | 'description' | 'descriptionAr',
    max: number,
  ) => {
    const value = cell(field)
    if (!value) return
    if (value.length > max) bad(field, 'too_long')
    else values[field] = value
  }
  for (const field of ['section', 'sectionAr', 'name', 'nameAr'] as const) text(field, 120)
  for (const field of ['barcode', 'sku'] as const) text(field, 60)
  for (const field of ['description', 'descriptionAr'] as const) text(field, 500)

  const price = cell('price').replace(/aed|درهم|\s/gi, '')
  if (price) {
    try {
      const fils = parseAed(plainDecimal(price) ?? price)
      if (fils < 0 || fils > 100_000_000) bad('price', 'not_a_price')
      else values.priceFils = fils
    } catch {
      bad('price', 'not_a_price')
    }
  }

  const oneOf = <T extends string>(field: ImportField, allowed: readonly T[]): T | undefined => {
    const value = code(cell(field))
    if (!value) return undefined
    const found = allowed.find((a) => a === value)
    if (!found) bad(field, 'unknown_value')
    return found
  }
  const type = oneOf('type', ITEM_TYPES)
  if (type) values.type = type
  const soldBy = oneOf('soldBy', ['portion', 'weight', 'open'] as const)
  if (soldBy) values.soldBy = soldBy
  const prepArea = oneOf('prepArea', PREP_AREAS)
  if (prepArea) values.prepArea = prepArea

  const manyOf = <T extends string>(field: ImportField, allowed: readonly T[]): T[] | undefined => {
    if (!cell(field)) return undefined
    const parts = list(cell(field))
    if (parts.some((p) => !allowed.includes(p as T))) {
      bad(field, 'unknown_value')
      return undefined
    }
    return [...new Set(parts as T[])]
  }
  const allergens = manyOf('allergens', ALLERGENS)
  if (allergens) values.allergens = allergens
  const diets = manyOf('diets', DIETS)
  if (diets) values.diets = diets
  if (cell('tags')) {
    const tags = list(cell('tags'))
    if (tags.every((t) => FoodTag.safeParse(t).success)) values.tags = [...new Set(tags)]
    else bad('tags', 'unknown_value')
  }

  for (const field of ['allergensConfirmed', 'containsAlcohol', 'containsPork'] as const) {
    const value = cell(field).toLowerCase()
    if (!value) continue
    if (YES.includes(value)) values[field] = true
    else if (NO.includes(value)) values[field] = false
    else bad(field, 'yes_or_no')
  }
  const limits = { minAge: [1, 99], calories: [0, 20_000], prepMinutes: [0, 600] } as const
  for (const field of ['minAge', 'calories', 'prepMinutes'] as const) {
    const value = cell(field)
    if (!value) continue
    const number = Number(value)
    const [min, max] = limits[field]
    if (Number.isInteger(number) && number >= min && number <= max) values[field] = number
    else bad(field, 'not_a_number')
  }
  return { values, problems }
}
