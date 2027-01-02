import type { Channel, Favourite, Habits } from '@mubinflow/contracts'
import { addDays, daysBetween, UAE_OFFSET_MINUTES } from '@mubinflow/core'

/**
 * What a guest usually does, worked out from their invoices and credit notes alone, so it can be rebuilt at any
 * time with the same result. Nothing here depends on today's date.
 */
export interface SoldLine {
  lineId: string
  menuItemId: string | null
  name: string
  nameAr: string | null
  type: string
  /** Thousandths of a portion. */
  qty: number
  soldBy: string
  options: { name: string; nameAr: string | null }[]
  amountFils: number
}

export interface SaleFact {
  invoiceId: string
  orderId: string | null
  branchId: string
  businessDay: string
  issuedAt: string
  channel: Channel
  covers: number | null
  totalFils: number
  lines: SoldLine[]
}

export interface CreditFact {
  invoiceId: string
  totalFils: number
  lines: { lineId: string; qty: number }[]
}

export interface Visit {
  day: string
  at: string
  branchId: string
  channel: Channel
  party: number | null
  totalFils: number
  lines: SoldLine[]
  invoices: string[]
}

/** Checks of one table on one evening are one visit. */
const SAME_VISIT_MS = 3 * 3_600_000

/** Takes refunded quantities off the lines. */
function netLines(sale: SaleFact, credits: CreditFact[]): SoldLine[] {
  const back = new Map<string, number>()
  for (const credit of credits) {
    for (const line of credit.lines) back.set(line.lineId, (back.get(line.lineId) ?? 0) + line.qty)
  }
  return sale.lines.flatMap((line) => {
    const qty = line.qty - (back.get(line.lineId) ?? 0)
    if (qty <= 0) return []
    return [{ ...line, qty, amountFils: Math.round((line.amountFils * qty) / line.qty) }]
  })
}

export function visitsOf(sales: readonly SaleFact[], credits: readonly CreditFact[]): Visit[] {
  const byInvoice = Map.groupBy(credits, (c) => c.invoiceId)
  const sorted = [...sales].sort(
    (a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.invoiceId.localeCompare(b.invoiceId),
  )
  const visits: (Visit & { last: number; orders: Set<string> })[] = []
  for (const sale of sorted) {
    const returned = byInvoice.get(sale.invoiceId) ?? []
    const totalFils = sale.totalFils - returned.reduce((s, c) => s + c.totalFils, 0)
    const time = Date.parse(sale.issuedAt)
    const visit = visits.findLast(
      (v) =>
        v.branchId === sale.branchId &&
        v.day === sale.businessDay &&
        ((sale.orderId && v.orders.has(sale.orderId)) || time - v.last <= SAME_VISIT_MS),
    )
    const lines = netLines(sale, returned)
    if (visit) {
      visit.totalFils += totalFils
      visit.lines.push(...lines)
      visit.invoices.push(sale.invoiceId)
      visit.last = Math.max(visit.last, time)
      if (sale.covers) visit.party = Math.max(visit.party ?? 0, sale.covers)
      if (sale.orderId) visit.orders.add(sale.orderId)
    } else {
      visits.push({
        day: sale.businessDay,
        at: sale.issuedAt,
        branchId: sale.branchId,
        channel: sale.channel,
        party: sale.covers,
        totalFils,
        lines,
        invoices: [sale.invoiceId],
        last: time,
        orders: new Set(sale.orderId ? [sale.orderId] : []),
      })
    }
  }
  // A visit that was refunded in full did not happen.
  return visits.filter((v) => v.totalFils > 0 || v.lines.some((l) => l.amountFils > 0))
}

const local = (at: string) => new Date(Date.parse(at) + UAE_OFFSET_MINUTES * 60_000)

/** The most common value. Ties go to the one seen last, which is the newer habit. */
function mode<T>(values: readonly T[]): T | null {
  const seen = new Map<T, { count: number; last: number }>()
  values.forEach((value, i) => {
    seen.set(value, { count: (seen.get(value)?.count ?? 0) + 1, last: i })
  })
  let best: { value: T; count: number; last: number } | null = null
  for (const [value, s] of seen) {
    if (!best || s.count > best.count || (s.count === best.count && s.last > best.last)) {
      best = { value, ...s }
    }
  }
  return best?.value ?? null
}

function favouritesOf(visits: Visit[], types: readonly string[]): Favourite[] {
  const items = new Map<
    string,
    { line: SoldLine; qty: number; visits: Set<number>; options: string[]; all: SoldLine[] }
  >()
  visits.forEach((visit, i) => {
    for (const line of visit.lines) {
      if (!types.includes(line.type)) continue
      const key = line.menuItemId ?? line.name
      const item = items.get(key) ?? { line, qty: 0, visits: new Set(), options: [], all: [] }
      // By weight, qty is grams: one serving counts as one.
      item.qty += line.soldBy === 'weight' ? 1 : line.qty / 1000
      item.visits.add(i)
      item.options.push(JSON.stringify(line.options.map((o) => ({ name: o.name, nameAr: o.nameAr }))))
      item.line = line
      items.set(key, item)
    }
  })
  return [...items.values()]
    .sort((a, b) => b.visits.size - a.visits.size || b.qty - a.qty || a.line.name.localeCompare(b.line.name))
    .slice(0, 3)
    .map(({ line, qty, options }) => ({
      menuItemId: line.menuItemId,
      name: line.name,
      nameAr: line.nameAr,
      times: Math.round(qty * 100) / 100,
      options: JSON.parse(mode(options) ?? '[]') as Favourite['options'],
    }))
}

export interface WorkedHabits extends Habits {
  visitDays: string[]
  lunchVisits: number
}

export function habitsOf(sales: readonly SaleFact[], credits: readonly CreditFact[]): WorkedHabits {
  const visits = visitsOf(sales, credits)
  const firstVisit = visits[0]?.day ?? null
  const lastVisit = visits.at(-1)?.day ?? null
  const totalFils = visits.reduce((s, v) => s + v.totalFils, 0)
  // Per month: over the last year of their custom, counted from their first visit in it.
  const yearStart = lastVisit ? addDays(lastVisit, -365) : ''
  const year = visits.filter((v) => v.day > yearStart)
  const yearFils = year.reduce((s, v) => s + v.totalFils, 0)
  const span = year[0] && lastVisit ? daysBetween(year[0].day, lastVisit) : 0
  const months = Math.max(1, span / 30.4)
  const parties = visits.flatMap((v) => (v.party ? [v.party] : [])).sort((a, b) => a - b)
  const channels = Map.groupBy(visits, (v) => v.channel)
  return {
    visits: visits.length,
    firstVisit,
    lastVisit,
    totalFils,
    averageFils: visits.length ? Math.round(totalFils / visits.length) : 0,
    monthlyFils: Math.round(yearFils / months),
    yearFils,
    usualWeekday: mode(visits.map((v) => new Date(`${v.day}T00:00:00Z`).getUTCDay())),
    usualHour: mode(visits.map((v) => local(v.at).getUTCHours())),
    usualParty: parties[Math.floor(parties.length / 2)] ?? null,
    usualBranchId: mode(visits.map((v) => v.branchId)),
    usualGapDays: null,
    regular: false,
    favourites: {
      food: favouritesOf(visits, ['food']),
      drinks: favouritesOf(visits, ['drink', 'alcohol']),
    },
    channels: [...channels]
      .map(([channel, list]) => ({ channel, times: list.length }))
      .sort((a, b) => b.times - a.times),
    visitDays: [...new Set(visits.map((v) => v.day))],
    lunchVisits: visits.filter((v) => {
      const hour = local(v.at).getUTCHours()
      return hour >= 11 && hour < 16
    }).length,
  }
}
