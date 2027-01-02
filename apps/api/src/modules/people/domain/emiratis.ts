import type { Establishment } from '@mubinflow/contracts'
import type { EmiratiRules } from '@mubinflow/uae-rules'

export interface Counted {
  nationality: string | null
  skilled: boolean
}

/**
 * What one establishment owes: a share of the skilled jobs from 50 staff, a number of Emiratis from 20 in the
 * listed sectors. Each trade licence is counted by itself.
 */
export function emiratisation(
  staff: readonly Counted[],
  rules: EmiratiRules,
  year: number,
  sector: 'ask' | 'listed' | 'not_listed',
): Omit<Establishment, 'id' | 'name' | 'nameAr'> {
  const emiratis = staff.filter((s) => s.nationality === 'uae')
  const counts = { headcount: staff.length, emiratis: emiratis.length }
  const rule =
    staff.length >= rules.largeFrom
      ? ('large' as const)
      : staff.length >= rules.smallFrom && sector !== 'not_listed'
        ? ('small' as const)
        : ('none' as const)
  if (rule === 'none')
    return { ...counts, rule, needed: null, shortfall: 0, fineFils: 0, finePer: 'month', publishedFor: null }
  if (rule === 'small') {
    const shortfall = Math.max(0, rules.smallEmiratis - emiratis.length)
    // The amount of the newest year that was published: later years keep the number.
    const latest = Math.max(...Object.keys(rules.smallMissedFils).map(Number))
    return {
      ...counts,
      rule,
      needed: rules.smallEmiratis,
      shortfall,
      fineFils: shortfall ? (rules.smallMissedFils[String(latest)] ?? 0) : 0,
      finePer: 'year',
      publishedFor: latest === year ? null : latest,
    }
  }
  const years = Object.keys(rules.largeShareBpByYear).map(Number)
  const latest = Math.max(...years)
  const share = rules.largeShareBpByYear[String(Math.min(year, latest))] ?? rules.largeShareBp
  const needed = Math.ceil((staff.filter((s) => s.skilled).length * share) / 10_000)
  const shortfall = Math.max(0, needed - emiratis.filter((s) => s.skilled).length)
  return {
    ...counts,
    rule,
    needed,
    shortfall,
    fineFils: shortfall * rules.largeShortfallFilsPerMonth,
    finePer: 'month',
    publishedFor: year > latest ? latest : null,
  }
}
