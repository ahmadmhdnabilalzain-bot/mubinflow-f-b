/**
 * What one person will cost in the months ahead, on the days the money is needed: a paper in the month it runs out, the
 * flight ticket on the day of the year they joined, and what end of service grows by. Nothing is guessed: where no price
 * has been entered, the cost is listed without one.
 */
import type { StaffCostKind, StaffCostPrices } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { addMonths, monthEnd, monthsServed, nextMonth } from './time.ts'

export interface CostPerson {
  startDate: string
  endDate: string | null
  documents: readonly { kind: string; expiresOn: string | null }[]
  /** What end of service has built up on a day, or null when no pay is recorded. */
  endOfService: ((on: string) => number) | null
}

export interface CostItem {
  month: string
  kind: StaffCostKind | 'end_of_service'
  date: string
  amountFils: number | null
  overdue: boolean
}

export function monthsAhead(today: string, count = 12): string[] {
  const months = [today.slice(0, 7)]
  while (months.length < count) months.push(nextMonth(months.at(-1) as string))
  return months
}

const PAPERS = new Set<string>([
  'visa',
  'labour_card',
  'emirates_id',
  'health_card',
  'health_insurance',
  'food_training',
])

export function costsAhead(
  person: CostPerson,
  prices: StaffCostPrices,
  today: string,
  months: readonly string[],
): CostItem[] {
  const last = monthEnd(months.at(-1) as string)
  // Nothing is paid for somebody after they have gone.
  const until = person.endDate && person.endDate < last ? person.endDate : last
  if (person.endDate && person.endDate < today) return []
  const items: CostItem[] = []
  const add = (kind: StaffCostKind | 'end_of_service', date: string, amountFils: number | null) => {
    const overdue = date < today
    const month = (overdue ? today : date).slice(0, 7)
    items.push({ month, kind, date, amountFils, overdue })
  }

  // The newest paper of each kind is the one that counts: a renewed one leaves the old one behind.
  const newest = new Map<string, string>()
  for (const d of person.documents) {
    if (!d.expiresOn || !PAPERS.has(d.kind)) continue
    if (d.expiresOn > (newest.get(d.kind) ?? '')) newest.set(d.kind, d.expiresOn)
  }
  for (const [kind, expires] of newest) {
    if (expires <= until) add(kind as StaffCostKind, expires, prices[kind as StaffCostKind])
  }

  // A yearly ticket, from the end of the first full year.
  if (prices.ticket !== 0) {
    for (let year = Math.max(1, Math.floor(monthsServed(person.startDate, today) / 12)); ; year++) {
      const due = addMonths(person.startDate, year * 12)
      if (due > until) break
      if (due >= today) add('ticket', due, prices.ticket)
    }
  }

  if (person.endOfService) {
    let before = person.endOfService(addDays(`${months[0]}-01`, -1))
    for (const month of months) {
      // biome-ignore lint/complexity/useMathMinMax: these are ISO dates (text), which Math cannot compare
      const day = monthEnd(month) < until ? monthEnd(month) : until
      if (day < `${month}-01`) break
      const built = person.endOfService(day)
      if (built > before)
        items.push({ month, kind: 'end_of_service', date: day, amountFils: built - before, overdue: false })
      before = built
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
}
