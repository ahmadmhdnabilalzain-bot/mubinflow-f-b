import type { BaseUnit, Fils, QtyMilli } from '@mubinflow/core'
import { readableQty } from '@mubinflow/core'
import { useMemo } from 'react'
import { useI18n, useT } from './index.tsx'

const ZONE = 'Asia/Dubai'

/** A day as the server sends it. */
export const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A month as the server sends it. */
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** Formatting for screens. Western digits in both languages, as UAE receipts use. */
export function useFormat() {
  const { lang, locale } = useI18n()
  const t = useT('common')
  return useMemo(() => {
    const amount = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: ZONE })
    const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: ZONE })
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: ZONE })
    const dateTime = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: ZONE,
    })
    // In Arabic a number that follows an English name would be drawn into it. This mark keeps them apart.
    const apart = (text: string) => (lang === 'ar' ? '\u200f' : '') + text
    // An amount and its unit stay on one line, and a minus does not turn the unit to the other side.
    const together = (text: string) => apart(text.replaceAll(' ', '\u00a0'))
    const asDate = (v: string) => new Date(v.length === 10 ? `${v}T12:00:00+04:00` : v)
    return {
      /** "AED 12.50" */
      money: (fils: Fils) => together(t('money', { amount: amount.format(fils / 100) })),
      /** "12.50", for columns that already say AED. */
      amount: (fils: Fils) => amount.format(fils / 100),
      number: (n: number) => number.format(n),
      percent: (bp: number) => percent.format(bp / 10_000),
      date: (iso: string) => apart(date.format(asDate(iso))),
      /** "March 2027", from "2027-03". */
      month: (yearMonth: string) => apart(month.format(asDate(`${yearMonth}-15`))),
      time: (iso: string) => apart(time.format(asDate(iso))),
      dateTime: (iso: string) => apart(dateTime.format(asDate(iso))),
      qty: (qty: QtyMilli, base: BaseUnit) => {
        const { value, unit } = readableQty(qty, base)
        return together(t('qty', { value: number.format(value), unit: t(`unit.${unit}`) }))
      },
    }
  }, [lang, locale, t])
}
