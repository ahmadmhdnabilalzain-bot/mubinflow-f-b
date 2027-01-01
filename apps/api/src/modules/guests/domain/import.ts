import type { ImportRow } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'

export interface Birthday {
  month: number
  day: number
  year: number | null
}

/** DD/MM, DD/MM/YYYY or YYYY-MM-DD, as people write them in the UAE. */
export function parseBirthday(text: string): Birthday | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim())
  const plain = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(text.trim())
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : plain
      ? [plain[3] ? Number(plain[3]) : null, Number(plain[2]), Number(plain[1])]
      : [null, 0, 0]
  // 2000 is a leap year, so 29 February is allowed without a year.
  const date = new Date(Date.UTC(year ?? 2000, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  if (year !== null && (year < 1900 || year > 2100)) return null
  return { month, day, year }
}

export interface CleanRow {
  name: string
  phone: string | null
  email: string | null
  birthday: Birthday | null
  language: 'en' | 'ar'
  tags: string[]
  note: string | null
  companyName: string | null
  marketing: boolean
}

export type RowProblem = 'no_name' | 'bad_phone' | 'duplicate_in_file' | 'bad_email' | 'bad_birthday'

const YES = ['yes', 'y', 'true', '1', 'نعم']

export function cleanRow(row: ImportRow): { row: CleanRow; problem: RowProblem | null } {
  const text = (v: string | null | undefined) => v?.trim() || null
  const phone = text(row.phone)
  const email = text(row.email)?.toLowerCase() ?? null
  const birthday = text(row.birthday)
  const language = text(row.language)?.toLowerCase() ?? ''
  const clean: CleanRow = {
    name: row.name.trim().slice(0, 120),
    phone: phone ? normalisePhone(phone) : null,
    email,
    birthday: birthday ? parseBirthday(birthday) : null,
    language: language.startsWith('ar') || language.includes('عرب') ? 'ar' : 'en',
    tags: (text(row.tags)?.split(/[,;،]/) ?? [])
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20),
    note: text(row.note),
    companyName: text(row.companyName),
    marketing: YES.includes(text(row.marketing)?.toLowerCase() ?? ''),
  }
  const problem: RowProblem | null = !clean.name
    ? 'no_name'
    : phone && !clean.phone
      ? 'bad_phone'
      : email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ? 'bad_email'
        : birthday && !clean.birthday
          ? 'bad_birthday'
          : null
  return { row: clean, problem }
}
