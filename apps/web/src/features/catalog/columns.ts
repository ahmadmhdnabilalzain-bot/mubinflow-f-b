import { IMPORT_FIELDS, type ImportField, type ItemRow } from '@mubinflow/contracts'
import type { Lang } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/catalog/ar.json'
import en from '@/shared/i18n/locales/catalog/en.json'
import type { SheetColumn } from '@/shared/lib/spreadsheet'

const TEXTS: Record<Lang, Record<string, string>> = { en, ar }

/** The heading of a spreadsheet column. */
export const columnLabel = (field: ImportField, lang: Lang) => TEXTS[lang][`column.${field}`] ?? field

const plain = (text: string) => text.trim().toLowerCase()

/** Matches the headings of a file to fields, in either language. Returns the column of each field found. */
export function guessColumns(headings: readonly string[]): Partial<Record<ImportField, number>> {
  const found: Partial<Record<ImportField, number>> = {}
  for (const field of IMPORT_FIELDS) {
    const names = [field, columnLabel(field, 'en'), columnLabel(field, 'ar')].map(plain)
    const column = headings.findIndex((h) => names.includes(plain(h)))
    if (column >= 0) found[field] = column
  }
  return found
}

const yesNo = (value: boolean) => (value ? 'yes' : 'no')

/** The menu as a spreadsheet, in the layout the import reads. */
export function itemColumns(lang: Lang): SheetColumn<ItemRow>[] {
  const values: Record<ImportField, (i: ItemRow) => string | number | null> = {
    section: (i) => i.sectionNames[0] ?? null,
    sectionAr: () => null,
    name: (i) => i.name,
    nameAr: (i) => i.nameAr,
    description: (i) => i.description,
    descriptionAr: (i) => i.descriptionAr,
    price: (i) => i.priceFils,
    type: (i) => i.type,
    soldBy: (i) => i.soldBy,
    prepArea: (i) => i.prepArea,
    allergens: (i) => i.allergens.join(', '),
    allergensConfirmed: (i) => yesNo(i.allergensConfirmed),
    diets: (i) => i.diets.join(', '),
    tags: (i) => i.tags.join(', '),
    containsAlcohol: (i) => yesNo(i.containsAlcohol),
    containsPork: (i) => yesNo(i.containsPork),
    minAge: (i) => i.minAge,
    calories: (i) => i.calories,
    prepMinutes: (i) => i.prepMinutes,
    barcode: (i) => i.barcode,
    sku: (i) => i.sku,
  }
  return IMPORT_FIELDS.map((field) => ({
    header: columnLabel(field, lang),
    kind: field === 'price' ? 'money' : 'text',
    value: values[field],
    width: field.startsWith('description') ? 40 : 18,
  }))
}
