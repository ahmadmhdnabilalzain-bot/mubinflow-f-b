import type { SpendRule, TablePriceTerms } from '@mubinflow/contracts'
import { minutesOf } from './availability.ts'

/** What a booking is asked for, worked out without a database. Money is fils. */

export interface SpendQuestion {
  tableIds: readonly string[]
  areaIds: readonly string[]
  /** 0 is Sunday. */
  weekday: number
  /** Minutes after midnight of the business day. */
  minutes: number
  party: number
  eventNight: boolean
}

/** What was agreed, kept on the booking with amounts as the rule says them: per table or per guest. */
export interface SpendTerms {
  ruleId: string
  minSpendFils: number
  depositFils: number
  prepay: boolean
  perPerson: boolean
  feeFils: number
  lateCancelHours: number
}

const within = (minutes: number, from: string | null, to: string | null): boolean => {
  if (!from && !to) return true
  const start = from ? minutesOf(from) : 0
  let end = to ? minutesOf(to) : 24 * 60 - 1
  // "22:00 to 02:00" runs past midnight.
  if (end < start) end += 24 * 60
  return minutes >= start && minutes <= end
}

export function fits(rule: SpendRule, q: SpendQuestion): boolean {
  const named = rule.tableIds.length > 0 || rule.areaIds.length > 0
  const here =
    rule.tableIds.some((id) => q.tableIds.includes(id)) || rule.areaIds.some((id) => q.areaIds.includes(id))
  return (
    (!named || here) &&
    (rule.days.length === 0 || rule.days.includes(q.weekday)) &&
    within(q.minutes, rule.from, rule.to) &&
    q.party >= rule.minParty &&
    (rule.eventNight === 'any' || (rule.eventNight === 'only') === q.eventNight)
  )
}

/** The first rule in the venue's order that fits. */
export const firstRule = (rules: readonly SpendRule[], q: SpendQuestion): SpendRule | undefined =>
  rules.find((r) => fits(r, q))

export const termsOfRule = (rule: SpendRule): SpendTerms => ({
  ruleId: rule.id,
  minSpendFils: rule.minSpendFils,
  depositFils: rule.depositFils,
  prepay: rule.prepay,
  perPerson: rule.perPerson,
  feeFils: rule.feeFils,
  lateCancelHours: rule.lateCancelHours,
})

/**
 * The terms of a party: those it agreed to while the same rule still fits, otherwise those of the rule that fits now.
 * A table with a price of its own for a night asks at least that much.
 */
export function spendTerms(
  rules: readonly SpendRule[],
  q: SpendQuestion,
  nightPrice: { minSpendFils: number; perPerson: boolean } | null,
  agreed?: SpendTerms | null,
): SpendTerms | null {
  const rule = firstRule(rules, q)
  const ruleId = rule?.id ?? (nightPrice ? 'night' : null)
  if (!ruleId) return null
  if (agreed && agreed.ruleId === ruleId) return agreed
  const base: SpendTerms = rule
    ? termsOfRule(rule)
    : {
        ruleId: 'night',
        minSpendFils: 0,
        depositFils: 0,
        prepay: false,
        perPerson: false,
        feeFils: 0,
        lateCancelHours: 24,
      }
  if (!nightPrice) return base
  const count = (perPerson: boolean) => (perPerson ? q.party : 1)
  const price = nightPrice.minSpendFils * count(nightPrice.perPerson)
  // The night's price is the minimum. What the rule asks in advance stays as the rule says it.
  return {
    ...base,
    minSpendFils: Math.ceil(price / count(base.perPerson)),
  }
}

export function amountsOf(terms: SpendTerms, party: number): TablePriceTerms {
  const times = terms.perPerson ? party : 1
  const minSpendFils = terms.minSpendFils * times
  const payFils = terms.prepay ? minSpendFils : terms.depositFils * times
  return {
    minSpendFils,
    payFils,
    prepay: terms.prepay,
    // Nothing can be kept that was not paid.
    feeFils: Math.min(terms.feeFils * times, payFils || terms.feeFils * times),
    lateCancelHours: terms.lateCancelHours,
  }
}
