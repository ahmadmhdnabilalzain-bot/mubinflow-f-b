import type { NightReport } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { reportRows } from './report-rows.ts'

const report = {
  takingsFils: 1_000,
  coverFils: 200,
  unpaidCoverFils: 30,
  feeFils: 400,
  promoFils: 50,
  commissionFils: 60,
  compFils: 70,
  walkoutFils: 80,
  profitFils: 490,
  promoters: [{ name: 'Rami', kind: 'promoter', guests: 7, spendFils: 900, commissionFils: 60 }],
} as unknown as NightReport

describe('the spreadsheet of a night', () => {
  it('has what was given away, the walk-outs and what each promoter earned', () => {
    const rows = reportRows(report, (key) => key)
    expect(rows).toContainEqual({ label: 'report.comps', fils: 70 })
    expect(rows).toContainEqual({ label: 'report.walkouts', fils: 80 })
    expect(rows.at(-1)).toEqual({ label: 'Rami', guests: 7, spendFils: 900, fils: 60 })
  })
})
