import type { Answer, InsightReport, ReportKind } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { localReader, type QuestionReader } from '../domain/question.ts'
import { branchesFor } from './access.ts'
import { report } from './reports.ts'
import { tradingDay } from './signals.ts'

let reader: QuestionReader = localReader

/** Where a language service plugs in. Whatever reads the question, the figures still come from the reports. */
export const setQuestionReader = (next: QuestionReader) => {
  reader = next
}

/** The column each report is read by, when a single figure answers. */
const MAIN: Partial<Record<ReportKind, string>> = {
  days: 'total',
  hours: 'total',
  weekdays: 'total',
  channels: 'total',
  tables: 'total',
  staff: 'net',
  branches: 'net',
  items: 'net',
  sections: 'net',
  methods: 'amount',
  discounts: 'discount',
  refunds: 'total',
  voids: 'value',
  profit_dishes: 'profit',
  prime: 'prime',
}
const TOP = 5
/** Reports whose rows are days or single events: the first of them says nothing. */
const NO_TOP: readonly ReportKind[] = ['days', 'voids', 'discounts', 'refunds', 'tax', 'prime']

const figuresOf = (found: InsightReport, values: readonly (number | string | null)[]): Answer['figures'] =>
  found.columns.flatMap((column, i) => {
    const value = values[i]
    return typeof value === 'number' ? [{ key: column.key, kind: column.kind, value }] : []
  })

export async function ask(ctx: Ctx, question: string): Promise<Answer> {
  const branches = await branchesFor(ctx, 'insights.view')
  const dishes = await itemIndex(ctx)
  const reading = await reader.read(question, {
    today: await tradingDay(ctx, branches[0]?.id as string),
    branches,
    dishes,
  })
  const branch = branches.find((b) => b.id === reading.branchId)
  const dish = dishes.find((d) => d.id === reading.dishId)
  const answer: Answer = {
    report: reading.report,
    from: reading.from,
    to: reading.to,
    assumedPeriod: reading.assumedPeriod,
    branch: branch ? { id: branch.id, name: branch.name, nameAr: branch.nameAr } : null,
    dish: dish ? { id: dish.id, name: dish.name, nameAr: dish.nameAr } : null,
    figures: [],
    top: [],
    topColumn: null,
  }
  if (!reading.report) return answer
  // The same door as the report itself: whoever may not open it gets no figure from it here either.
  const found = await report(ctx, reading.report, {
    from: reading.from,
    to: reading.to,
    ...(branch ? { branchId: branch.id } : {}),
    compare: 'none',
  })
  if (dish) {
    const row = found.rows.find((r) => r.key === dish.id)
    // A dish that sold nothing has no row, and nothing is what it sold.
    return { ...answer, figures: figuresOf(found, row?.values ?? found.columns.map(() => 0)) }
  }
  const at = found.columns.findIndex((c) => c.key === MAIN[reading.report as ReportKind])
  const column = found.columns[at]
  return {
    ...answer,
    figures: found.rows.length > 0 ? figuresOf(found, found.totals) : [],
    topColumn: column && !NO_TOP.includes(reading.report) ? column : null,
    top:
      column && !NO_TOP.includes(reading.report)
        ? found.rows
            .toSorted((a, b) => Number(b.values[at]) - Number(a.values[at]))
            .slice(0, TOP)
            .map((r) => ({ name: r.name, nameAr: r.nameAr, code: r.code, value: Number(r.values[at]) }))
        : [],
  }
}
