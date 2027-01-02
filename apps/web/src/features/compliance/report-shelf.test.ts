import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { REPORT_GROUPS, REPORT_SHELF } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import ar from '../../shared/i18n/locales/compliance/ar.json' with { type: 'json' }
import en from '../../shared/i18n/locales/compliance/en.json' with { type: 'json' }

/**
 * Pages of money, compliance and the team that hold no report an authority asks for. A new page in these groups is
 * either put on the shelf (contracts/compliance/report-shelf.ts) or named here, so that none is forgotten.
 */
const NOT_A_REPORT = [
  'compliance/reports',
  // Running the team day by day.
  'team/tasks',
  'team/rota',
  'team/procedures',
  'team/performance',
  'team/hiring',
  'team/handover',
  'team/first-day',
  'team/costs',
  'team/announcements',
  'waiter-sections',
  'contests',
  'approvals',
  // The company's own money: nobody outside asks for these as they stand.
  'money/profit',
  'money/pay-suppliers',
  'money/partners',
  'money/my-share',
  'money/month-end',
  'money/till',
  'money/shifts',
  'money/payouts',
  'money/payments',
  'money/fee-check',
  'money/chargebacks',
  'money/franchise',
  'money/expenses',
  'money/customer-accounts',
  'money/cash-flow',
  'money/budget',
  'money/bank',
  // Papers for a buyer of the business, not for an authority.
  'money/sale-folder',
]

const src = path.resolve(import.meta.dirname, '../..')
const pages = globSync('pages/console/**/route.ts', { cwd: src }).map((file) => {
  const text = readFileSync(path.join(src, file), 'utf8')
  return {
    path: /path: '([^']*)'/.exec(text)?.[1] ?? '',
    group: /group: '([^']*)'/.exec(text)?.[1] ?? '',
    permission: /permission: '([^']*)'/.exec(text)?.[1] ?? '',
  }
})

describe('the report shelf', () => {
  it('has every page of money, compliance and the team on it, or says why not', () => {
    const watched = pages.filter((p) => ['money', 'compliance', 'team'].includes(p.group)).map((p) => p.path)
    const shelf: string[] = REPORT_SHELF.map((r) => r.page)
    expect(watched.filter((p) => !shelf.includes(p) && !NOT_A_REPORT.includes(p))).toEqual([])
    expect(NOT_A_REPORT.filter((p) => shelf.includes(p))).toEqual([])
  })

  it('lists each report once', () => {
    const keys = REPORT_SHELF.map((r) => r.key)
    expect(keys).toEqual([...new Set(keys)])
  })

  it('shows a report only to somebody who may open its page', () => {
    const wrong = REPORT_SHELF.filter((r) => {
      const needed = pages.find((p) => p.path === r.page)?.permission
      // A report may ask for more than its page, as the alcohol figures on the serving page do.
      return needed !== r.permission && r.key !== 'alcohol'
    }).map((r) => r.key)
    expect(wrong).toEqual([])
  })

  it('opens only pages that exist', () => {
    const all = pages.map((p) => p.path)
    expect(REPORT_SHELF.filter((r) => !all.includes(r.page))).toEqual([])
  })

  it('says of each report, in both languages, what it is and for whom', () => {
    for (const texts of [en, ar] as Record<string, string>[]) {
      const missing = [
        ...REPORT_SHELF.flatMap((r) =>
          ['name', 'what', 'whom'].map((part) => `shelf.report.${r.key}.${part}`),
        ),
        ...REPORT_GROUPS.map((g) => `shelf.group.${g}`),
      ].filter((key) => !texts[key])
      expect(missing).toEqual([])
    }
  })
})
