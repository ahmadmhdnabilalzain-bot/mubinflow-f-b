import {
  type DayReport,
  type MoneyReport,
  PAID_BEFORE,
  type PaperReport,
  type ShiftSummary,
} from '@mubinflow/contracts'
import { formatAed } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { printReport } from '../../devices/index.ts'
import { codeForSale, listValue } from '../../guests/index.ts'
import { type Key, words } from '../infrastructure/words.ts'
import { findPayment } from './money.ts'
import { dayReport, shiftReport } from './reports.ts'
import { codeStillTheirs } from './value-sales.ts'

type Row = PaperReport['rows'][number]

const line = (key: Key, value: string, before = '', after = ''): Row => {
  const { en, ar } = words(key)
  return { type: 'line', en: `${before}${en}${after}`, ar: `${before}${ar}${after}`, value }
}
const heading = (key: Key): Row => ({ type: 'heading', ...words(key) })
const named = (key: Key, values: Record<string, string | number>) => {
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (all, name) => String(values[name] ?? all))
  const { en, ar } = words(key)
  return { en: fill(en), ar: fill(ar) }
}
const time = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(new Date(iso))

/** The same figures, in the same order, as the report on the screen. */
function rowsOf(report: MoneyReport): Row[] {
  const { cash } = report
  const money = (lines: MoneyReport['taken']) =>
    lines.map((l) => line(`method.${l.method}`, formatAed(l.amountFils + l.tipFils), '', ` (${l.count})`))
  return [
    heading('report.taken'),
    ...money(report.taken.filter((l) => !PAID_BEFORE.includes(l.method))),
    ...(report.taken.length ? [] : [heading('report.nothing')]),
    ...(report.taken.some((l) => PAID_BEFORE.includes(l.method))
      ? [heading('report.paid_before'), ...money(report.taken.filter((l) => PAID_BEFORE.includes(l.method)))]
      : []),
    ...(report.givenBack.length ? [heading('report.given_back'), ...money(report.givenBack)] : []),
    ...(report.tips.length
      ? [
          heading('report.tips'),
          ...report.tips.map((tip): Row => {
            const nobody = words('report.no_name')
            return {
              type: 'line',
              en: tip.name ?? nobody.en,
              ar: tip.name ? null : nobody.ar,
              value: formatAed(tip.tipFils),
            }
          }),
        ]
      : []),
    { type: 'rule' },
    heading('report.drawer'),
    line('report.float', formatAed(cash.floatFils)),
    line('report.cash_sales', formatAed(cash.salesFils)),
    ...(cash.aheadFils ? [line('report.cash_ahead', formatAed(cash.aheadFils))] : []),
    line('report.cash_tips', formatAed(cash.tipsFils)),
    line('report.cash_refunds', formatAed(cash.refundsFils)),
    line('report.pay_in', formatAed(cash.payInFils)),
    line('report.pay_out', formatAed(cash.payOutFils)),
    line('report.dropped', formatAed(cash.droppedFils)),
    line('report.expected', formatAed(cash.expectedFils)),
    ...(cash.stillOpenFils ? [line('report.still_open_fils', formatAed(cash.stillOpenFils))] : []),
    ...(cash.countedFils === null ? [] : [line('report.counted', formatAed(cash.countedFils))]),
    ...(cash.closingDropFils ? [line('report.closing_drop', formatAed(cash.closingDropFils))] : []),
    ...(cash.differenceFils === null ? [] : [line('report.difference', formatAed(cash.differenceFils))]),
    ...report.differences.map(
      (d): Row => ({
        type: 'line',
        en: [d.drawer, d.name, d.reason].filter(Boolean).join(' · '),
        ar: null,
        value: formatAed(d.differenceFils),
      }),
    ),
    line('report.no_sales', String(report.noSales)),
    ...(report.movements.length
      ? [
          heading('report.movements'),
          ...report.movements.map((m) =>
            line(
              `drawer.${m.kind}`,
              formatAed(m.amountFils),
              `${time(m.at)} · `,
              ` · ${[m.by, m.reason].filter(Boolean).join(' · ')}`,
            ),
          ),
        ]
      : []),
  ]
}

/** The same warnings as on the screen, above the figures. */
const warningsOf = (report: DayReport): Row[] => [
  ...report.openDrawers.map((d): Row => {
    const day = d.businessDay.split('-').reverse().join('/')
    return {
      type: 'heading',
      ...named('report.still_open', { drawer: d.drawer, name: d.userName, date: day }),
    }
  }),
  ...(report.cashInOtherDaysFils
    ? [
        {
          type: 'heading' as const,
          ...named('report.other_days', { amount: `AED ${formatAed(report.cashInOtherDaysFils)}` }),
        },
      ]
    : []),
]

const shiftTitle = (shift: ShiftSummary) => {
  const kind = words(shift.status === 'closed' ? 'shifts.z_report' : 'shift.x_report')
  const number = named('shift.number', { number: shift.number })
  return { en: `${kind.en} · ${number.en}`, ar: `${kind.ar} · ${number.ar}` }
}

/**
 * An X or Z report of a shift, or the report of a trading day, on the receipt printer. Each press prints one.
 * No printer: no job, and the screen's own printing is used.
 */
export async function printMoneyReport(
  ctx: Ctx,
  of: { shiftId: string } | { day: string },
): Promise<{ jobIds: string[] }> {
  if ('day' in of) {
    const report = await dayReport(ctx, of.day)
    const title = words('shifts.day_report')
    return printReport(ctx, {
      report: {
        title: { en: `${title.en} · ${of.day}`, ar: `${title.ar} · ${of.day}` },
        rows: [...warningsOf(report), ...rowsOf(report)].slice(0, 300),
      },
    })
  }
  const report = await shiftReport(ctx, of.shiftId)
  const { shift } = report
  const who: Row = { type: 'line', en: `${shift.userName} · ${shift.drawer}`, value: shift.businessDay }
  return printReport(ctx, {
    report: { title: shiftTitle(shift), rows: [who, ...rowsOf(report)].slice(0, 300) },
  })
}

/**
 * The paper a buyer takes away for a gift card, pass or credit. It carries the code only for whoever just sold it;
 * otherwise its last letters. No printer: no job, and the screen's own printing is used.
 */
export async function printValueReceipt(
  ctx: Ctx,
  paymentId: string,
  tillId?: string | null,
): Promise<{ jobIds: string[] }> {
  const sale = await findPayment(ctx, paymentId)
  const sold = sale?.purpose === 'gift_card' || sale?.purpose === 'store_credit'
  if (!sale || !sold || sale.branchId !== ctx.branch) throw notFound('Payment')
  const account = (await listValue(ctx)).find((a) => a.id === sale.referenceId)
  if (!account) throw notFound('Payment')
  const until = sale.takenBy ? codeStillTheirs(ctx, sale) : null
  const code = until ? await codeForSale(ctx, paymentId) : null
  const day = (date: string) => date.split('-').reverse().join('/')
  const rows: Row[] = [
    line('receipt_value.code', code ? '{secret}' : `…${account.codeEnd}`),
    line('receipt_value.paid', `AED ${formatAed(sale.amountFils)}`),
    line(`method.${sale.method}`, formatAed(sale.amountFils)),
    ...(account.kind === 'pass' ? [line('receipt_value.uses', String(account.original))] : []),
    ...(account.expiresOn ? [line('receipt_value.until', day(account.expiresOn))] : []),
    { type: 'rule' },
    heading('receipt_value.not_invoice'),
  ]
  return printReport(ctx, {
    report: { title: words(`cards.kind.${account.kind}`), rows },
    tillId,
    ...(code && until ? { secret: { value: code, until } } : {}),
  })
}
