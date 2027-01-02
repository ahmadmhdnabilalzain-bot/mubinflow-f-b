import { JOBS, type Job } from '@mubinflow/contracts'
import { type Fils, parseAed } from '@mubinflow/core'

/** What a spreadsheet says about one person, read into what a staff file takes. */

const ARABIC_JOBS: Record<string, Job> = {
  مدير: 'manager',
  مشرف: 'supervisor',
  شيف: 'chef',
  طاهي: 'cook',
  طباخ: 'cook',
  'مساعد مطبخ': 'kitchen_helper',
  باريستا: 'barista',
  ساقي: 'bartender',
  بارتندر: 'bartender',
  نادل: 'waiter',
  'مضيف استقبال': 'host',
  مضيف: 'host',
  'أمين صندوق': 'cashier',
  كاشير: 'cashier',
  'عامل نظافة': 'cleaner',
  سائق: 'driver',
  'أمين مخزن': 'store_keeper',
  'معلم شيشة': 'shisha',
  'حارس أمن': 'security',
}

const ENGLISH_JOBS: Record<string, Job> = {
  waitress: 'waiter',
  hostess: 'host',
  'kitchen assistant': 'kitchen_helper',
  'store keeper': 'store_keeper',
  storekeeper: 'store_keeper',
  'head chef': 'chef',
  guard: 'security',
}

export function readJob(text: string): Job | null {
  const word = text.trim().toLowerCase().replaceAll(/\s+/g, ' ')
  const code = word.replaceAll(/[ -]/g, '_')
  if ((JOBS as readonly string[]).includes(code)) return code as Job
  return ENGLISH_JOBS[word] ?? ARABIC_JOBS[word] ?? null
}

/** "2027-01-31", or day first as it is written in the Gulf: "31/01/2027". */
export function readDate(text: string): string | null {
  const value = text.trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value)
  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value)
  const parts = iso ? [iso[1], iso[2], iso[3]] : dayFirst ? [dayFirst[3], dayFirst[2], dayFirst[1]] : null
  if (!parts) return null
  const [y, m, d] = parts.map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (y < 1990 || y > 2100 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  return date.toISOString().slice(0, 10)
}

/** Dirhams as typed in a sheet: "2,500", "2500.5" or "AED 2,500". */
export function readDirhams(text: string): Fils | null {
  const cleaned = text.replaceAll(/aed|درهم|,|\s/gi, '')
  try {
    const fils = parseAed(cleaned)
    return fils >= 0 && fils <= 100_000_000 ? fils : null
  } catch {
    return null
  }
}
