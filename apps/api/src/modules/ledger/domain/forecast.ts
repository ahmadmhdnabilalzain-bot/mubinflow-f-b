import type { CashForecast, ForecastKind } from '@mubinflow/contracts'
import { addDays, daysBetween } from '@mubinflow/core'
import { addMonths, monthOf } from './periods.ts'

export const WEEKS = 13

export interface DatedAmount {
  date: string
  /** Positive is money in. */
  amountFils: number
  kind: ForecastKind
  /** Who a cheque is made out to, where the movement is a cheque. */
  cheque?: string
}

export interface ForecastInput {
  today: string
  openingFils: number
  limitFils: number
  /** Known or planned movements. Anything already overdue counts in the first week. */
  items: DatedAmount[]
  /** Usual takings by weekday, Sunday first. */
  salesByWeekday: number[]
  /** Usual weekly purchases and running costs, beyond what is already billed. */
  usual: { suppliersFils: number; runningFils: number }
  whatIf: { amountFils: number; date: string; monthly: boolean } | null
  salesBp: number
}

/** Bills already received cover the first two weeks of purchases. */
const BILLED_WEEKS = 2

export function forecast(input: ForecastInput): Pick<CashForecast, 'weeks' | 'warningWeek' | 'uncovered'> {
  const { today } = input
  const end = addDays(today, WEEKS * 7 - 1)
  const items = [...input.items]
  if (input.whatIf) {
    const { amountFils, date, monthly } = input.whatIf
    for (let i = 0; i < 4; i++) {
      const on = monthly ? `${addMonths(monthOf(date), i)}-${date.slice(8)}` : date
      items.push({ date: on, amountFils, kind: 'what_if' })
      if (!monthly) break
    }
  }
  let money = input.openingFils
  const weeks: CashForecast['weeks'] = []
  for (let w = 0; w < WEEKS; w++) {
    const from = addDays(today, w * 7)
    const to = addDays(from, 6)
    const sums = new Map<ForecastKind, number>()
    const add = (kind: ForecastKind, fils: number) => {
      if (fils !== 0) sums.set(kind, (sums.get(kind) ?? 0) + fils)
    }
    for (let d = 0; d < 7; d++) {
      const day = addDays(from, d)
      // Today's takings are already counted.
      if (daysBetween(today, day) === 0) continue
      const usual = input.salesByWeekday[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? 0
      add('sales', Math.round((usual * (10_000 + input.salesBp)) / 10_000))
    }
    if (w >= BILLED_WEEKS) add('suppliers_usual', -input.usual.suppliersFils)
    add('running_usual', -input.usual.runningFils)
    for (const item of items) {
      // biome-ignore lint/complexity/useMathMinMax: these are ISO dates (text), which Math cannot compare
      const date = item.date < today ? today : item.date
      if (date >= from && date <= to && date <= end) add(item.kind, item.amountFils)
    }
    money += [...sums.values()].reduce((s, v) => s + v, 0)
    weeks.push({
      from,
      to,
      items: [...sums].map(([kind, amountFils]) => ({ kind, amountFils })),
      closingFils: money,
    })
  }
  // A cheque handed over that falls in a week ending with less than nothing would come back unpaid.
  const uncovered = items.flatMap((i) => {
    const week = weeks.find((w) => i.date >= w.from && i.date <= w.to)
    return i.cheque !== undefined && i.amountFils < 0 && week && week.closingFils < 0
      ? [{ date: i.date, party: i.cheque, amountFils: -i.amountFils }]
      : []
  })
  uncovered.sort((a, b) => a.date.localeCompare(b.date))
  return { weeks, warningWeek: weeks.find((w) => w.closingFils < input.limitFils)?.from ?? null, uncovered }
}
