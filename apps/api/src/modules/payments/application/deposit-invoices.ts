import type { Ctx } from '../../../platform/context.ts'
import { feeProfile, issueAdvanceInvoice, issueCreditNote, taxChoices } from '../../tax/index.ts'
import { lockDeposit, openDeposits } from './deposits.ts'

/**
 * Where the business chose to give a booking deposit its tax invoice on receipt: the invoices standing for a deposit
 * always add up to what is left of it. Called after every change of that money. A deposit never invoiced is left as
 * it is, unless it is a booking deposit being received now.
 */
export async function matchDepositInvoice(ctx: Ctx, depositId: string, received = false): Promise<void> {
  await lockDeposit(ctx, depositId)
  const rows = await ctx.tx
    .selectFrom('payments.depositInvoice')
    .select(['invoiceId', 'fils'])
    .where('depositId', '=', depositId)
    .execute()
  if (!rows.length && !(received && (await taxChoices(ctx)).depositInvoice === 'at_receipt')) return
  const profile = await feeProfile(ctx, { channel: 'phone' })
  // No tax invoice without a tax number.
  if (!rows.length && profile.vatBp === 0) return
  const left = (await openDeposits(ctx, depositId))[0]?.leftFils ?? 0
  const standing = rows.reduce((s, r) => s + r.fils, 0)
  if (standing === left) return

  const note = (invoiceId: string, fils: number) =>
    ctx.tx
      .insertInto('payments.depositInvoice')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        depositId,
        invoiceId,
        fils,
        at: ctx.now.toISOString(),
      })
      .execute()
  // The whole of what stands is taken back and what is left is invoiced anew: no share of a fils to work out.
  for (const invoice of rows.filter((r) => r.fils > 0)) {
    if (rows.some((r) => r.invoiceId === invoice.invoiceId && r.fils < 0)) continue
    await issueCreditNote(
      ctx,
      { invoiceId: invoice.invoiceId, reason: 'Deposit used or returned / استخدام العربون أو رده' },
      { advance: true },
    )
    await note(invoice.invoiceId, -invoice.fils)
  }
  if (left <= 0) return
  const treat = await ctx.tx
    .selectFrom('payments.payment as p')
    .innerJoin('payments.treat as t', 't.id', 'p.referenceId')
    .select('t.id')
    .where('p.id', '=', depositId)
    .executeTakeFirst()
  const invoice = await issueAdvanceInvoice(ctx, {
    checkId: ctx.newId(),
    orderId: null,
    orderNumber: null,
    channel: 'phone',
    // Not a visit yet.
    guestId: null,
    staffId: null,
    tableName: null,
    covers: null,
    buyer: null,
    feeProfile: { ...profile, serviceChargeBp: 0, municipalityFeeBp: 0, priceBasis: 'all_inclusive' },
    lines: [
      {
        lineId: ctx.newId(),
        menuItemId: null,
        name: treat ? 'Paid ahead as a treat' : 'Deposit for a booking',
        nameAr: treat ? 'مدفوع مقدماً كضيافة' : 'عربون حجز',
        type: 'service',
        qty: 1_000,
        soldBy: 'portion',
        unitPriceFils: left,
        options: [],
        grossFils: left,
        discountFils: 0,
        amountFils: left,
        vatCategory: 'S',
        chargeable: false,
      },
    ],
    payments: [{ paymentId: ctx.newId(), method: 'deposit', amountFils: left, tipFils: 0 }],
  })
  await note(invoice.id, left)
}
