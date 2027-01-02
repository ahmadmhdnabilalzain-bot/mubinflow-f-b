import type { Buyer, PaymentInput, ResellerStatement } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, forbidden, notFound } from '../../../platform/errors.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { receiveFromCustomer } from '../../ledger/index.ts'
import { feeProfile, issueInvoice, taxDocument } from '../../tax/index.ts'
import { PAYMENT_DAYS } from '../domain/billing.ts'
import { COMPANY_CLOSING_HOUR } from './account.ts'
import type { StaffCtx } from './staff-context.ts'

/** What resellers owe the seller: a share of what they invoice, invoiced from the seller's own books. */

const reseller = async (staff: StaffCtx, id: string) => {
  const row = await staff.tx
    .selectFrom('operator.reseller')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Reseller')
  return row
}

/** Earned on the invoices of its customers that stand, less what the seller has already invoiced. */
async function unbilled(staff: StaffCtx, resellerId: string): Promise<number> {
  const earned = await staff.tx
    .selectFrom('operator.charge')
    .select((eb) => eb.fn.sum<number>('resellerShareFils').as('fils'))
    .where('resellerId', '=', resellerId)
    .where('cancelledAt', 'is', null)
    .executeTakeFirstOrThrow()
  const billed = await staff.tx
    .selectFrom('operator.resellerCharge')
    .select((eb) => eb.fn.sum<number>('netFils').as('fils'))
    .where('resellerId', '=', resellerId)
    .executeTakeFirstOrThrow()
  return Number(earned.fils ?? 0) - Number(billed.fils ?? 0)
}

/** The seller sees any reseller's; a reseller sees its own. */
export async function statement(staff: StaffCtx, id: string): Promise<ResellerStatement> {
  if (staff.staff.resellerId && staff.staff.resellerId !== id) throw forbidden('operator.business')
  staff.require('business')
  const row = await reseller(staff, id)
  const charges = await staff.tx
    .selectFrom('operator.resellerCharge')
    .selectAll()
    .where('resellerId', '=', id)
    .orderBy('createdAt', 'desc')
    .execute()
  return {
    name: row.name,
    sharePercent: row.sharePercent,
    unbilledFils: await unbilled(staff, id),
    invoices: charges.map((c) => ({
      id: c.id,
      number: c.invoiceNumber,
      issuedOn: c.issuedOn,
      dueOn: c.dueOn,
      netFils: c.netFils,
      totalFils: c.totalFils,
      paidOn: c.paidOn,
    })),
  }
}

export async function setShare(staff: StaffCtx, id: string, sharePercent: number | null) {
  staff.requireSeller('business')
  await reseller(staff, id)
  await staff.tx.updateTable('operator.reseller').set({ sharePercent }).where('id', '=', id).execute()
  await staff.log('reseller_share_set', { details: { id, sharePercent } })
  return { ok: true as const }
}

const sellerBooks = async (staff: StaffCtx) => {
  const { sellerCompanyId, sellerBranchId } = await staff.tx
    .selectFrom('operator.business')
    .select(['sellerCompanyId', 'sellerBranchId'])
    .executeTakeFirstOrThrow()
  if (!sellerCompanyId || !sellerBranchId) throw conflict('no_seller', 'Set up your own business first')
  return { companyId: sellerCompanyId, branchId: sellerBranchId }
}

/** Invoices what is owed and not yet invoiced. A credit given since the last time comes off first. */
export async function billReseller(staff: StaffCtx, id: string) {
  staff.requireSeller('business')
  await sql`select pg_advisory_xact_lock(hashtextextended('operator.reseller_charge', 0))`.execute(staff.tx)
  const row = await reseller(staff, id)
  const owed = await unbilled(staff, id)
  if (owed <= 0) throw conflict('nothing_owed', 'Nothing is owed that has not been invoiced')
  const books = await sellerBooks(staff)
  // The reseller's own company names itself; until it has one, the name it was signed up with.
  const buyer: Buyer =
    row.sellerCompanyId && row.sellerBranchId
      ? await staff.inCompany(
          row.sellerCompanyId,
          async (ctx: Ctx) => {
            const [company, branch] = [await getCompany(ctx), await getBranch(ctx, ctx.branch)]
            return {
              name: company.legalName,
              trn: company.trn,
              address: branch.address ?? `${branch.name}, ${branch.emirate}`,
              emirate: branch.emirate,
            }
          },
          row.sellerBranchId,
        )
      : { name: row.name, address: row.name }
  const today = businessDay(staff.now, COMPANY_CLOSING_HOUR)
  const invoice = await staff.inCompany(
    books.companyId,
    async (ctx) => {
      const profile = await feeProfile(ctx, { channel: 'web' })
      const fees = { ...profile, serviceChargeBp: 0, municipalityFeeBp: 0, priceBasis: 'exclusive' as const }
      const lines = [
        {
          lineId: ctx.newId(),
          menuItemId: null,
          name: `Reseller share up to ${today}`,
          nameAr: `حصة الموزّع حتى ${today}`,
          type: 'service' as const,
          qty: 1_000,
          soldBy: 'portion' as const,
          unitPriceFils: owed,
          options: [],
          grossFils: owed,
          discountFils: 0,
          amountFils: owed,
          vatCategory: 'S' as const,
          chargeable: false,
        },
      ]
      const { totals } = taxDocument(lines, fees)
      return issueInvoice(ctx, {
        checkId: null,
        orderId: null,
        orderNumber: null,
        channel: 'web',
        guestId: null,
        staffId: null,
        tableName: null,
        covers: null,
        buyer,
        feeProfile: fees,
        lines,
        payments: [
          { paymentId: ctx.newId(), method: 'house_account', amountFils: totals.totalFils, tipFils: 0 },
        ],
      })
    },
    books.branchId,
  )
  await staff.tx
    .insertInto('operator.resellerCharge')
    .values({
      id: staff.newId(),
      resellerId: id,
      issuedOn: today,
      dueOn: addDays(today, PAYMENT_DAYS),
      netFils: owed,
      totalFils: invoice.totals.totalFils,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
    })
    .execute()
  await staff.log('reseller_invoiced', { details: { id, number: invoice.number } })
  return { ok: true as const }
}

export async function recordResellerPayment(
  staff: StaffCtx,
  chargeId: string,
  input: Omit<PaymentInput, 'customerId'>,
) {
  staff.requireSeller('business')
  const charge = await staff.tx
    .selectFrom('operator.resellerCharge')
    .selectAll()
    .where('id', '=', chargeId)
    .forUpdate()
    .executeTakeFirst()
  if (!charge) throw notFound('Invoice')
  if (charge.paidOn) throw conflict('charge_paid', 'This invoice is already paid')
  const row = await reseller(staff, charge.resellerId)
  const books = await sellerBooks(staff)
  await staff.tx
    .updateTable('operator.resellerCharge')
    .set({ paidOn: input.paidOn, paidMethod: input.method, paidReference: input.reference ?? null })
    .where('id', '=', chargeId)
    .execute()
  await staff.inCompany(
    books.companyId,
    (ctx) =>
      receiveFromCustomer(ctx, {
        sourceKey: charge.id,
        date: input.paidOn,
        amountFils: charge.totalFils,
        into: input.method === 'cash' ? 'cash' : 'bank',
        party: row.name,
        branchId: books.branchId,
      }),
    books.branchId,
  )
  await staff.log('reseller_paid', { details: { number: charge.invoiceNumber } })
  return { ok: true as const }
}
