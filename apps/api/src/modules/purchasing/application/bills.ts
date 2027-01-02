import type { BillDetail, BillInput, CreditInput, EventPayload, SupplierBill } from '@mubinflow/contracts'
import { addDays, applyRate, localDate } from '@mubinflow/core'
import { vatRateOn } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { entityAt } from '../../identity/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { markIncomingUsed } from '../../tax/index.ts'
import { aboveOrder, billKey, billStatus, billTotals, compare, costOfLine, qtyOf } from '../domain/amounts.ts'
import { checkConsigned } from './consignment.ts'
import { useDraft } from './drafts.ts'
import { buyingSettings } from './orders.ts'
import { receive } from './receipts.ts'
import { assertDepositNotRecorded } from './returnables.ts'
import { getSupplier, insertPrice } from './suppliers.ts'

const FIVE_YEARS = 60
const writeOffOf = (line: { account: string; writeOffMonths?: number | null | undefined }) =>
  line.account === 'equipment' ? (line.writeOffMonths ?? FIVE_YEARS) : null

/** A bill is never edited. It is matched to what arrived, and its prices become the ingredient costs. */
export async function postBill(ctx: Ctx, input: z.output<typeof BillInput>) {
  const supplier = await getSupplier(ctx, input.supplierId)
  if (input.date > localDate(ctx.now)) throw invalid('bill_date', 'The bill date is in the future')
  if (!supplier.trn && input.lines.some((l) => l.vatFils > 0)) {
    throw invalid(
      'vat_without_trn',
      'This supplier has no tax number, so the bill cannot carry VAT. Add the number to the supplier, or enter the amount without VAT',
    )
  }
  await ctx.lock(`purchasing.bills:${supplier.id}`)
  const key = billKey(input.number)
  const same = await ctx.tx
    .selectFrom('purchasing.bill')
    .select(['id', 'date'])
    .where('supplierId', '=', supplier.id)
    .where('numberKey', '=', key)
    .executeTakeFirst()
  // An e-invoice of a bill already typed in from paper is joined to it: nothing is booked a second time.
  const joined = same ? await joinEInvoice(ctx, input, same.id) : false
  if (same && joined) return { id: same.id }
  if (same) throw conflict('bill_duplicate', 'This bill was already entered', { date: same.date })

  const id = ctx.newId()
  // The picture that was read is the picture of the bill.
  const draft = input.draftId
    ? await useDraft(ctx, input.draftId, { id, supplierId: supplier.id, lines: input.lines })
    : null
  const einvoiceId = input.einvoiceId ?? draft?.einvoiceId ?? null

  const ids = input.lines.flatMap((l) => (l.ingredientId ? [l.ingredientId] : []))
  const ingredients = new Map((await ingredientIndex(ctx, [...new Set(ids)])).map((i) => [i.id, i]))
  if (ids.some((i) => !ingredients.has(i))) throw notFound('Ingredient')
  const linked = input.lines.flatMap((l) => (l.receiptLineId ? [l.receiptLineId] : []))
  const received = new Map(
    linked.length === 0
      ? []
      : (
          await ctx.tx
            .selectFrom('purchasing.receiptLine as l')
            .innerJoin('purchasing.receipt as r', 'r.id', 'l.receiptId')
            .leftJoin('purchasing.billLine as b', 'b.receiptLineId', 'l.id')
            .leftJoin('purchasing.orderLine as o', 'o.id', 'l.orderLineId')
            .select([
              'o.priceFils as orderPriceFils',
              'o.packQty as orderPackQty',
              'l.id',
              'l.ingredientId',
              'l.packName',
              'l.packQty',
              'l.packs',
              'l.freePacks',
              'l.consigned',
              'l.valueFils',
              'b.id as billed',
              'r.id as receiptId',
            ])
            .where('l.id', 'in', linked)
            .where('r.supplierId', '=', supplier.id)
            .where('r.branchId', '=', ctx.branch)
            .execute()
        ).map((l) => [l.id, l]),
  )
  if (new Set(linked).size !== linked.length)
    throw conflict('already_billed', 'These goods are already on a bill')
  for (const line of input.lines) {
    if (!line.receiptLineId) continue
    const from = received.get(line.receiptLineId)
    if (!from || from.ingredientId !== line.ingredientId) throw notFound('Delivery line')
    if (from.billed) throw conflict('already_billed', 'These goods are already on a bill')
    if (from.consigned) throw conflict('consigned_here', 'These goods are on consignment: bill what was used')
  }
  await checkConsigned(ctx, supplier.id, input.lines)

  // A price well above what was ordered needs somebody who may approve orders, where the company asks for it.
  const { billAboveOrderPercent } = await buyingSettings(ctx)
  const dearer =
    billAboveOrderPercent !== null &&
    input.lines.some((line) => {
      const from = line.receiptLineId ? received.get(line.receiptLineId) : undefined
      if (!from || !line.qty || from.orderPriceFils === null || from.orderPackQty === null) return false
      const ordered = { priceFils: from.orderPriceFils, packQty: from.orderPackQty }
      return aboveOrder({ qty: line.qty, netFils: line.netFils }, ordered, billAboveOrderPercent)
    })
  if (dearer) await ctx.allow('purchasing.approve_order')

  const fileId = input.fileId ?? draft?.fileId ?? null
  // A scan of a bill shows prices: only people who may see bills can open it. It stays off venue servers once it is in
  // the cloud. Delivery and waste photos are left open, the venue needs those offline.
  if (fileId) await protectFile(ctx, fileId, 'purchasing.view')

  // VAT comes back only when both the supplier and this company are registered for it.
  const ownTrn = (await entityAt(ctx, ctx.branchId)).trn
  const registered = Boolean(supplier.trn && ownTrn)
  // A business that is not registered declares nothing.
  const reverseCharge = ownTrn ? (input.reverseCharge ?? null) : null
  /** What a line costs: VAT that never comes back is part of it, also the VAT the business put on itself. */
  const lineCost = (l: (typeof input.lines)[number]) =>
    reverseCharge
      ? l.netFils + (l.claimVat ? 0 : applyRate(l.netFils, vatRateOn(input.date)))
      : costOfLine(l, registered)
  const totals = billTotals(input.lines, registered)
  const dueDate = input.dueDate ?? addDays(input.date, supplier.termsDays)
  await ctx.tx
    .insertInto('purchasing.bill')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      supplierId: supplier.id,
      number: input.number,
      numberKey: key,
      date: input.date,
      dueDate,
      fileId,
      note: input.note ?? null,
      reverseCharge,
      ...totals,
    })
    .execute()
  const toReceive = input.receiveNow
    ? input.lines.filter((l) => l.account === 'stock' && !l.receiptLineId && !l.consigned)
    : []
  // Goods taken in with the bill count as billed, so they cannot be billed a second time.
  const takenIn = new Map<(typeof toReceive)[number], string>()
  let takenInReceipt: string | undefined
  if (toReceive.length > 0) {
    const receipt = await receive(
      ctx,
      {
        supplierId: supplier.id,
        reference: input.number,
        lines: toReceive.map((l) => ({
          ingredientId: l.ingredientId ?? '',
          packName: l.description,
          packQty: l.qty ?? 0,
          packs: 1_000,
          priceFils: l.netFils,
          refusedPacks: 0,
          freePacks: l.freeQty && l.qty ? Math.round((l.freeQty * 1_000) / l.qty) : 0,
          consigned: false,
        })),
      },
      // The goods were put away before the paper arrived, so there is no temperature to take. A bill entered late says
      // when they came: booked today, they would leave a month end asking for a bill it has.
      { checkTemperature: false, billed: true, came: input.date },
    )
    takenInReceipt = receipt.id
    for (const [i, line] of toReceive.entries()) takenIn.set(line, receipt.lineIds[i] ?? '')
  }
  // Refused when somebody already made a bill of it, which also takes back everything above.
  if (einvoiceId) await markIncomingUsed(ctx, einvoiceId, id)
  await ctx.tx
    .insertInto('purchasing.billLine')
    .values(
      input.lines.map((l, position) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        billId: id,
        account: l.account,
        description: l.description,
        ingredientId: l.account === 'stock' ? (l.ingredientId ?? null) : null,
        qty: l.account === 'stock' ? (l.qty ?? null) : null,
        netFils: l.netFils,
        vatFils: l.vatFils,
        claimVat: l.claimVat,
        writeOffMonths: writeOffOf(l),
        receiptLineId: l.receiptLineId ?? takenIn.get(l) ?? null,
        freeQty: l.freeQty ?? null,
        consigned: l.consigned,
        position,
      })),
    )
    .execute()

  for (const line of input.lines) {
    const from = line.receiptLineId ? received.get(line.receiptLineId) : undefined
    if (!from || !line.qty) continue
    // Keeps the supplier's price list true to what was really charged.
    await insertPrice(ctx, supplier.id, {
      ingredientId: from.ingredientId,
      packName: from.packName,
      packQty: from.packQty,
      priceFils: Math.round((line.netFils * from.packQty) / line.qty),
    })
  }

  await ctx.emit('purchasing.bill_posted', {
    billId: id,
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierNameAr: supplier.nameAr,
    supplierTrn: supplier.trn,
    reverseCharge,
    number: input.number,
    date: input.date,
    dueDate,
    lines: input.lines.map((l) => {
      const stock = l.account === 'stock' && l.ingredientId && l.qty
      const from = l.receiptLineId ? received.get(l.receiptLineId) : undefined
      const free = from ? qtyOf(from.packQty, from.freePacks) : (l.freeQty ?? 0)
      // Nothing was booked when consigned goods arrived, so the whole bill is their cost.
      const delivery = l.consigned
        ? { consigned: true, receivedFils: 0 }
        : from
          ? { receiptId: from.receiptId, receivedFils: from.valueFils }
          : takenIn.has(l)
            ? { receiptId: takenInReceipt, receivedFils: l.netFils }
            : {}
      return {
        account: l.account,
        description: l.description,
        netFils: l.netFils,
        vatFils: l.vatFils,
        costFils: lineCost(l),
        ...(writeOffOf(l) ? { writeOffMonths: writeOffOf(l) ?? undefined } : {}),
        ...(stock
          ? {
              ingredientId: l.ingredientId ?? undefined,
              qty: l.qty ?? undefined,
              ...(free ? { freeQty: free } : {}),
              ...delivery,
            }
          : {}),
      }
    }),
    ...totals,
  })
  await ctx.audit('purchasing.bill_posted', {
    entity: 'bill',
    entityId: id,
    details: { number: input.number, totalFils: totals.totalFils },
  })
  await ctx.live('purchasing')
  return { id }
}

export async function listBills(ctx: Ctx, id?: string): Promise<SupplierBill[]> {
  let query = ctx.tx
    .selectFrom('purchasing.bill as b')
    .innerJoin('purchasing.supplier as s', 's.id', 'b.supplierId')
    .select((eb) => [
      'b.id',
      'b.supplierId',
      's.name as supplierName',
      's.nameAr as supplierNameAr',
      'b.number',
      'b.date',
      'b.dueDate',
      'b.fileId',
      'b.netFils',
      'b.vatFils',
      'b.totalFils',
      'b.recoverableVatFils',
      eb
        .selectFrom('purchasing.payment as p')
        .select((e) => e.fn.sum<string>('p.amountFils').as('x'))
        .whereRef('p.billId', '=', 'b.id')
        .as('paid'),
      eb
        .selectFrom('purchasing.credit as c')
        .select((e) => e.fn.sum<string>('c.totalFils').as('x'))
        .whereRef('c.billId', '=', 'b.id')
        .as('credited'),
    ])
    .where('b.branchId', '=', ctx.branch)
    .orderBy('b.date', 'desc')
    .orderBy('b.createdAt', 'desc')
    .limit(500)
  if (id) query = query.where('b.id', '=', id)
  return (await query.execute()).map(({ paid, credited, ...b }) => {
    const paidFils = Number(paid ?? 0)
    const creditedFils = Number(credited ?? 0)
    return { ...b, paidFils, creditedFils, status: billStatus(b.totalFils, paidFils, creditedFils) }
  })
}

export async function getBill(ctx: Ctx, id: string): Promise<BillDetail> {
  const [bill] = await listBills(ctx, id)
  if (!bill) throw notFound('Bill')
  const row = await ctx.tx
    .selectFrom('purchasing.bill')
    .select(['note', 'reverseCharge'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow()
  const lines = await ctx.tx
    .selectFrom('purchasing.billLine as l')
    .leftJoin('purchasing.receiptLine as r', 'r.id', 'l.receiptLineId')
    .leftJoin('purchasing.orderLine as o', 'o.id', 'r.orderLineId')
    .select([
      'o.priceFils as orderPriceFils',
      'o.packQty as orderPackQty',
      'l.id',
      'l.account',
      'l.description',
      'l.ingredientId',
      'l.qty',
      'l.netFils',
      'l.vatFils',
      'l.claimVat',
      'l.writeOffMonths',
      'r.packQty',
      'r.packs',
      'r.valueFils',
    ])
    .where('l.billId', '=', id)
    .orderBy('l.position')
    .execute()
  const credits = await ctx.tx
    .selectFrom('purchasing.credit')
    .select(['id', 'number', 'date', 'totalFils', 'reason'])
    .where('billId', '=', id)
    .orderBy('date')
    .execute()
  return {
    ...bill,
    note: row.note,
    reverseCharge: row.reverseCharge as BillDetail['reverseCharge'],
    lines: lines.map(({ packQty, packs, valueFils, orderPriceFils, orderPackQty, ...l }) => {
      const difference =
        packQty !== null && packs !== null && valueFils !== null && l.qty !== null
          ? compare({ qty: l.qty, netFils: l.netFils }, { qty: qtyOf(packQty, packs), valueFils })
          : { qtyDifference: null, priceDifferenceFils: null }
      // Asked against what the order said, which a changed delivery price would otherwise hide.
      const orderDifferenceFils =
        orderPriceFils !== null && orderPackQty !== null && l.qty !== null
          ? l.netFils - Math.round((orderPriceFils * l.qty) / orderPackQty)
          : null
      return {
        ...l,
        account: l.account as BillDetail['lines'][number]['account'],
        ...difference,
        orderDifferenceFils,
      }
    }),
    credits,
  }
}

export async function creditBill(ctx: Ctx, billId: string, input: z.output<typeof CreditInput>) {
  await ctx.lock(`purchasing.bill:${billId}`)
  const bill = await getBill(ctx, billId)
  const number = await ctx.tx
    .selectFrom('purchasing.credit')
    .select('id')
    .where('supplierId', '=', bill.supplierId)
    .where('number', '=', input.number)
    .executeTakeFirst()
  if (number) throw conflict('credit_duplicate', 'This credit note was already entered')
  const before = await ctx.tx
    .selectFrom('purchasing.creditLine as l')
    .innerJoin('purchasing.credit as c', 'c.id', 'l.creditId')
    .select(['l.billLineId', 'l.netFils', 'l.vatFils', 'l.returnedQty'])
    .where('c.billId', '=', billId)
    .execute()
  const lines = input.lines.filter((l) => l.netFils > 0 || l.vatFils > 0 || l.returnedQty > 0)
  if (lines.length === 0) throw invalid('credit_empty', 'Enter what is credited')
  const credited: {
    account: string
    netFils: number
    vatFils: number
    claimVat: boolean
    billLine: number
  }[] = []
  for (const line of lines) {
    const billed = bill.lines.find((l) => l.id === line.billLineId)
    if (!billed) throw notFound('Bill line')
    const { netFils, vatFils } = line
    const billLine = bill.lines.indexOf(billed)
    credited.push({ account: billed.account, claimVat: billed.claimVat, netFils, vatFils, billLine })
    const earlier = before.filter((b) => b.billLineId === line.billLineId)
    const total = (pick: (b: (typeof earlier)[number]) => number) => earlier.reduce((s, b) => s + pick(b), 0)
    if (
      total((b) => b.netFils) + line.netFils > billed.netFils ||
      total((b) => b.vatFils) + line.vatFils > billed.vatFils ||
      total((b) => b.returnedQty) + line.returnedQty > (billed.qty ?? 0)
    ) {
      throw invalid('credit_too_much', 'The credit is more than what was billed')
    }
  }
  const deposit = credited
    .filter((l) => l.account === 'returnables')
    .reduce((sum, l) => sum + l.netFils + (l.claimVat ? 0 : l.vatFils), 0)
  if (deposit > 0) await assertDepositNotRecorded(ctx, billId, deposit)
  // VAT that was never claimed with the bill is not given back either.
  const claimed = bill.recoverableVatFils > 0
  const { recoverableVatFils, ...totals } = billTotals(credited, claimed)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.credit')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      billId,
      supplierId: bill.supplierId,
      number: input.number,
      date: input.date,
      reason: input.reason,
      ...totals,
    })
    .execute()
  await ctx.tx
    .insertInto('purchasing.creditLine')
    .values(lines.map((l) => ({ id: ctx.newId(), companyId: ctx.companyId, creditId: id, ...l })))
    .execute()
  const returned = lines.flatMap((l) => {
    const ingredientId = bill.lines.find((b) => b.id === l.billLineId)?.ingredientId
    return ingredientId && l.returnedQty > 0 ? [{ ingredientId, qty: l.returnedQty }] : []
  })
  const costOfCredit = (l: (typeof credited)[number]) =>
    bill.reverseCharge
      ? l.netFils + (l.claimVat ? 0 : applyRate(l.netFils, vatRateOn(bill.date)))
      : costOfLine(l, claimed)
  // A line with money off and nothing sent back corrects what those goods cost.
  const goneBack = new Set(lines.filter((l) => l.returnedQty > 0).map((l) => l.billLineId))
  const priceCuts = credited.flatMap((l) => {
    const billed = bill.lines[l.billLine]
    const costFils = costOfCredit(l)
    return billed?.ingredientId && !goneBack.has(billed.id) && costFils > 0
      ? [{ billLine: l.billLine, ingredientId: billed.ingredientId, costFils }]
      : []
  })
  await ctx.emit('purchasing.supplier_credit_posted', {
    creditId: id,
    billId,
    supplierId: bill.supplierId,
    date: input.date,
    ...totals,
    recoverableVatFils,
    lines: credited.map((l) => ({
      account: l.account,
      costFils: costOfCredit(l),
      billLine: l.billLine,
    })),
    returned,
    priceCuts,
  })
  await ctx.audit('purchasing.credit_posted', {
    entity: 'bill',
    entityId: billId,
    details: { number: input.number },
  })
  await ctx.live('purchasing')
  return { id }
}

/** The ledger paid a supplier: the bills it covers show as paid. */
export async function onSupplierPaid(ctx: Ctx, event: EventPayload<'ledger.supplier_paid'>): Promise<void> {
  const known = new Set(
    (
      await ctx.tx
        .selectFrom('purchasing.bill')
        .select('id')
        .where(
          'id',
          'in',
          event.bills.map((b) => b.billId),
        )
        .execute()
    ).map((b) => b.id),
  )
  for (const bill of event.bills.filter((b) => known.has(b.billId))) {
    await ctx.tx
      .insertInto('purchasing.payment')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        billId: bill.billId,
        paymentId: event.paymentId,
        date: event.date,
        amountFils: bill.amountFils,
      })
      .onConflict((c) => c.doNothing())
      .execute()
  }
  await ctx.live('purchasing', { branchId: null })
}

async function joinEInvoice(
  ctx: Ctx,
  input: { einvoiceId?: string | null | undefined; draftId?: string | null | undefined },
  billId: string,
): Promise<boolean> {
  const draft = input.draftId
    ? await ctx.tx
        .selectFrom('purchasing.billDraft')
        .select(['id', 'einvoiceId'])
        .where('id', '=', input.draftId)
        .where('status', '=', 'ready')
        .forUpdate()
        .executeTakeFirst()
    : undefined
  const einvoiceId = input.einvoiceId ?? draft?.einvoiceId
  if (!einvoiceId) return false
  await markIncomingUsed(ctx, einvoiceId, billId)
  if (draft) {
    await ctx.tx
      .updateTable('purchasing.billDraft')
      .set({ status: 'posted', billId })
      .where('id', '=', draft.id)
      .execute()
  }
  await ctx.live('purchasing')
  return true
}

/** What the bills of this branch charge to utilities, newest first, for reading them against sales. */
export async function utilityBills(ctx: Ctx, since: string) {
  const rows = await ctx.tx
    .selectFrom('purchasing.billLine as l')
    .innerJoin('purchasing.bill as b', 'b.id', 'l.billId')
    .innerJoin('purchasing.supplier as s', 's.id', 'b.supplierId')
    .select((eb) => [
      'b.id',
      'b.number',
      'b.date',
      's.name as supplierName',
      eb.fn.sum<string>('l.netFils').as('net'),
    ])
    .where('b.branchId', '=', ctx.branch)
    .where('b.date', '>=', since)
    .where('l.account', '=', 'utilities')
    .groupBy(['b.id', 's.name'])
    .orderBy('b.date', 'desc')
    .execute()
  return rows.map((r) => ({
    purchasingBillId: r.id,
    number: r.number,
    date: r.date,
    supplierName: r.supplierName,
    costFils: Number(r.net),
  }))
}
