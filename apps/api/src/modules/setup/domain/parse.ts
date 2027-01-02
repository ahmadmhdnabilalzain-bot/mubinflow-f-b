import type { Job } from '@mubinflow/contracts'
import { plainDecimal } from '@mubinflow/core'

/** Reading what people type into spreadsheets: Arabic digits, thousand commas, the currency, dates either way round. */

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

export const plain = (text: string | undefined): string =>
  (text ?? '')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/٫/g, '.')
    .trim()

/** A number, or nothing when the cell is empty. NaN when it cannot be read. */
export function readNumber(text: string | undefined): number | undefined {
  const cleaned = plain(text).replace(/aed|درهم|dhs?|\s/gi, '')
  if (!cleaned) return undefined
  const digits = plainDecimal(cleaned)
  return digits === null ? Number.NaN : Number(digits)
}

/** YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY, as YYYY-MM-DD. Nothing when empty, null when it is no date. */
export function readDate(text: string | undefined): string | null | undefined {
  const value = plain(text)
  if (!value) return undefined
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value)
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value)
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : local
      ? [Number(local[3]), Number(local[2]), Number(local[1])]
      : [0, 0, 0]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (year < 2000 || year > 2100 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

const UNITS = {
  g: ['g', 'gm', 'gr', 'gram', 'grams', 'غرام', 'جرام'],
  kg: ['kg', 'kgs', 'kilo', 'kilogram', 'kilograms', 'كيلو', 'كغ'],
  ml: ['ml', 'millilitre', 'milliliter', 'مل'],
  l: ['l', 'lt', 'ltr', 'litre', 'liter', 'litres', 'liters', 'لتر'],
  pc: ['pc', 'pcs', 'piece', 'pieces', 'each', 'ea', 'unit', 'units', 'nos', 'حبة', 'قطعة'],
  dozen: ['dozen', 'dz', 'doz', 'درزن'],
} as const

export type ImportUnit = keyof typeof UNITS

export function readUnit(text: string | undefined): ImportUnit | undefined {
  const value = plain(text).toLowerCase().replace(/\.$/, '')
  return (Object.keys(UNITS) as ImportUnit[]).find((unit) =>
    (UNITS[unit] as readonly string[]).includes(value),
  )
}

const ROLES = {
  manager: ['manager', 'مدير'],
  cashier: ['cashier', 'كاشير', 'أمين الصندوق'],
  waiter: ['waiter', 'waitress', 'server', 'captain', 'نادل'],
  kitchen: ['kitchen', 'chef', 'cook', 'barista', 'bartender', 'مطبخ', 'طباخ', 'شيف'],
  store_keeper: ['store_keeper', 'store keeper', 'storekeeper', 'أمين المخزن'],
  host: ['host', 'hostess', 'reception', 'مضيف'],
  accountant: ['accountant', 'محاسب'],
  driver: ['driver', 'delivery', 'rider', 'سائق'],
} as const

/** The standard role a job title means. Nobody is made an owner by a file. */
export function readRole(text: string | undefined): keyof typeof ROLES | undefined {
  const value = plain(text).toLowerCase()
  return (Object.keys(ROLES) as (keyof typeof ROLES)[]).find((role) =>
    (ROLES[role] as readonly string[]).includes(value),
  )
}

const JOB_WORDS: Record<Job, string[]> = {
  manager: ['manager', 'مدير'],
  supervisor: ['supervisor', 'مشرف'],
  chef: ['chef', 'head chef', 'شيف'],
  cook: ['cook', 'kitchen', 'طباخ', 'مطبخ'],
  kitchen_helper: ['kitchen helper', 'helper', 'steward', 'مساعد مطبخ'],
  barista: ['barista', 'باريستا'],
  bartender: ['bartender', 'barman'],
  waiter: ['waiter', 'waitress', 'server', 'captain', 'نادل'],
  host: ['host', 'hostess', 'reception', 'مضيف'],
  cashier: ['cashier', 'كاشير', 'أمين الصندوق'],
  cleaner: ['cleaner', 'عامل نظافة'],
  driver: ['driver', 'delivery', 'rider', 'سائق'],
  store_keeper: ['store keeper', 'storekeeper', 'store_keeper', 'أمين المخزن'],
  shisha: ['shisha', 'معلم شيشة'],
  security: ['security', 'guard', 'حارس'],
  other: ['other', 'accountant', 'محاسب', 'أخرى'],
}

/** The job on a staff file that a title means. */
export function readJob(text: string | undefined): Job | undefined {
  const value = plain(text).toLowerCase().replace(/_/g, ' ')
  return (Object.keys(JOB_WORDS) as Job[]).find(
    (job) => job.replace(/_/g, ' ') === value || JOB_WORDS[job].includes(value),
  )
}

export const same = (a: string): string => a.trim().toLowerCase()
