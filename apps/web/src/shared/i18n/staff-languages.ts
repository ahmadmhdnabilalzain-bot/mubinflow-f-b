/**
 * Languages kitchen and floor staff read, for their own screens only: their page, the clock screen and the payslip.
 * The rest of the product is in English and Arabic. Texts not translated show in English. The translations were
 * made by a machine and are waiting for a person who speaks each language to check them.
 */
export const STAFF_LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'ar', name: 'العربية' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'ur', name: 'اردو' },
  { code: 'bn', name: 'বাংলা' },
  { code: 'tl', name: 'Filipino' },
  { code: 'ml', name: 'മലയാളം' },
  { code: 'ne', name: 'नेपाली' },
  { code: 'ta', name: 'தமிழ்' },
] as const

export type StaffLanguage = (typeof STAFF_LANGUAGES)[number]['code']
/** The ones that only staff screens know. */
export type ExtraLanguage = Exclude<StaffLanguage, 'en' | 'ar'>

/** How numbers and dates are written for a reader of each, with western digits as on UAE receipts. */
export const LOCALES: Record<ExtraLanguage, string> = {
  hi: 'hi-IN-u-nu-latn',
  ur: 'ur-PK-u-nu-latn',
  bn: 'bn-BD-u-nu-latn',
  tl: 'fil-PH-u-nu-latn',
  ml: 'ml-IN-u-nu-latn',
  ne: 'ne-NP-u-nu-latn',
  ta: 'ta-IN-u-nu-latn',
}

export const isExtra = (code: string): code is ExtraLanguage => code in LOCALES

const files = import.meta.glob<Record<string, string>>('./staff/*.json', { import: 'default' })

/** The staff texts of one language, grouped by namespace like the others. */
export async function loadStaffTexts(
  language: ExtraLanguage,
): Promise<Record<string, Record<string, string>>> {
  const load = files[`./staff/${language}.json`]
  const out: Record<string, Record<string, string>> = {}
  for (const [key, text] of Object.entries(load ? await load() : {})) {
    const [namespace = '', rest = ''] = key.split(/:(.*)/s)
    const table = out[namespace] ?? {}
    table[rest] = text
    out[namespace] = table
  }
  return out
}
