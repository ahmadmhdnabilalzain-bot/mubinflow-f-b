import type { MarketingSettings } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { MARKETING_HOURS } from '@mubinflow/uae-rules'
import { normaliseText } from './names.ts'

const ALCOHOL = [
  'alcohol',
  'beer',
  'wine',
  'vodka',
  'whisky',
  'whiskey',
  'gin',
  'rum',
  'tequila',
  'champagne',
  'prosecco',
  'cocktail',
  'cocktails',
  'liquor',
  'booze',
  'happy hour',
  'ladies night',
  'brunch with drinks',
  'house pour',
  'خمر',
  'خمور',
  'كحول',
  'كحولية',
  'بيرة',
  'نبيذ',
  'فودكا',
  'ويسكي',
  'شمبانيا',
  'كوكتيل',
  'مشروبات روحية',
] // prettier-ignore

/** Words that advertise alcohol, which may not be advertised. Names of the venue's own drinks count too. */
export function alcoholWords(message: string, ownDrinks: readonly string[] = []): string[] {
  const text = ` ${normaliseText(message)} `
  // Arabic words take "ال" and "و" in front.
  return [...ALCOHOL, ...ownDrinks].filter((word) => {
    const w = normaliseText(word)
    if (!w) return false
    return /[a-z]/.test(w) ? text.includes(` ${w} `) : new RegExp(` (و)?(ال)?${w}( |ات )`).test(text)
  })
}

export function withinOuterHours(from: string, to: string): boolean {
  return from >= MARKETING_HOURS.outer.from && to <= MARKETING_HOURS.outer.to && from < to
}

const localTime = (at: Date) => new Date(at.getTime() + UAE_OFFSET_MINUTES * 60_000)

export function inSendingHours(at: Date, hours: { from: string; to: string }): boolean {
  const time = localTime(at).toISOString().slice(11, 16)
  return time >= hours.from && time < hours.to
}

/** The first moment at or after `at` when a message may go out. */
export function nextSendingTime(at: Date, hours: { from: string; to: string }): Date {
  if (inSendingHours(at, hours)) return at
  const local = localTime(at).toISOString()
  const day =
    local.slice(11, 16) < hours.from
      ? local.slice(0, 10)
      : localTime(new Date(at.getTime() + 86_400_000))
          .toISOString()
          .slice(0, 10)
  return new Date(`${day}T${hours.from}:00+04:00`)
}

export const DEFAULT_MARKETING: MarketingSettings = {
  from: MARKETING_HOURS.standard.from,
  to: MARKETING_HOURS.standard.to,
  maxPerWeek: 2,
  approvalConfirmed: false,
}

/** Every message says who sends it and how to stop. */
export function messageBody(text: string, language: 'en' | 'ar', company: string, stopLink: string): string {
  const stop = language === 'ar' ? `لإيقاف الرسائل: ${stopLink}` : `Stop these messages: ${stopLink}`
  return `${text.trim()}\n${company}\n${stop}`
}
