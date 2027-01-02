import type { NightReport } from '@mubinflow/contracts'

export interface ReportRow {
  label: string
  guests?: number
  spendFils?: number
  fils: number
}

/** What the night's spreadsheet holds: every figure on screen, then what each promoter and host is paid from. */
export function reportRows(report: NightReport, t: (key: string) => string): ReportRow[] {
  const figures = [
    ['report.takings', report.takingsFils],
    ['report.cover', report.coverFils],
    ['report.unpaid_cover', report.unpaidCoverFils],
    ['report.fee', report.feeFils],
    ['report.promo', report.promoFils],
    ['report.commission', report.commissionFils],
    ['report.comps', report.compFils],
    ['report.walkouts', report.walkoutFils],
    ['report.profit', report.profitFils],
  ] as const
  return [
    ...figures.map(([key, fils]) => ({ label: t(key), fils })),
    ...report.promoters.map((p) => ({
      label: p.name,
      guests: p.guests,
      spendFils: p.spendFils,
      fils: p.commissionFils,
    })),
  ]
}
