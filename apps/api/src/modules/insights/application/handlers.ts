import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { addedTipsFor, billRefundsFor } from '../../payments/index.ts'
import { saleCostsFor } from '../../stock/index.ts'
import { documentsFor } from '../../tax/index.ts'
import { recordAddedTips, recordCosts, recordCreditNote, recordInvoice, recordRefunds } from './facts.ts'
import { watchGuestCluster, watchMargins } from './signals.ts'

export async function onInvoice(ctx: Ctx, invoice: EventPayload<'tax.invoice_issued'>) {
  // Money taken in advance is no sale yet: the sale is counted when it is invoiced in full.
  if (invoice.advance) return
  await watchMargins(ctx, await recordInvoice(ctx, invoice))
  await watchGuestCluster(ctx, invoice)
}

export const onCreditNote = async (ctx: Ctx, note: EventPayload<'tax.credit_note_issued'>) => {
  if (!note.advance) await recordCreditNote(ctx, note, null)
}

export async function onSaleCost(ctx: Ctx, cost: EventPayload<'stock.sale_costed'>) {
  const costs = cost.lines.map((line) => ({
    ...line,
    part: 0,
    branchId: ctx.branch,
    channel: cost.channel,
    businessDay: cost.businessDay,
  }))
  await watchMargins(ctx, await recordCosts(ctx, costs))
}

/** Only what goes back onto the shelf changes what sales cost. Waste and counts are stock's own reports. */
export async function onStockValue(ctx: Ctx, change: EventPayload<'stock.value_changed'>) {
  if (change.kind !== 'sale_reversed') return
  await recordCosts(
    ctx,
    [],
    [
      {
        eventId: change.sourceId,
        branchId: ctx.branch,
        businessDay: change.businessDay,
        valueFils: change.valueFils,
      },
    ],
  )
}

export async function onRefunded(ctx: Ctx, refund: EventPayload<'payments.refunded'>) {
  if (refund.purpose !== 'check') return
  await recordRefunds(ctx, [{ ...refund, branchId: ctx.branch }])
}

export async function onCaptured(ctx: Ctx, payment: EventPayload<'payments.captured'>) {
  if (payment.tipOf) await recordAddedTips(ctx, [{ ...payment, branchId: ctx.branch }])
}

/** Documents that another server wrote arrive as rows, not as events. */
export async function onRowsArrived(ctx: Ctx, table: string, ids: string[]): Promise<void> {
  switch (table) {
    case 'tax.invoice':
    case 'tax.invoice_line':
    case 'tax.credit_note':
    case 'tax.credit_note_line': {
      const { invoices, creditNotes } = await documentsFor(ctx, {
        [table === 'tax.invoice'
          ? 'invoiceIds'
          : table === 'tax.invoice_line'
            ? 'invoiceLineIds'
            : table === 'tax.credit_note'
              ? 'creditNoteIds'
              : 'creditNoteLineIds']: ids,
      })
      for (const invoice of invoices) await recordInvoice(ctx, invoice)
      for (const { note, staffId } of creditNotes) await recordCreditNote(ctx, note, staffId)
      return
    }
    case 'stock.sale_line':
    case 'stock.sale_void': {
      const { costs, returns } = await saleCostsFor(
        ctx,
        table === 'stock.sale_line' ? { saleLineRowIds: ids } : { voidRowIds: ids },
      )
      await recordCosts(ctx, costs, returns)
      return
    }
    case 'payments.refund':
      await recordRefunds(ctx, await billRefundsFor(ctx, { ids }))
      return
    case 'payments.payment':
      await recordAddedTips(ctx, await addedTipsFor(ctx, { ids }))
  }
}
