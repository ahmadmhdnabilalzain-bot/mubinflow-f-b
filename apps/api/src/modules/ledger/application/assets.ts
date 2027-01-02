import type { Asset, AssetInput, AssetSale, DisposalInput, EventPayload } from '@mubinflow/contracts'
import { allocate, extractVat, localDate } from '@mubinflow/core'
import type { Selectable } from 'kysely'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { entityAt, getBranch } from '../../identity/index.ts'
import { monthOf, monthRange } from '../domain/periods.ts'
import { depreciationPlan } from '../domain/schedules.ts'
import { accountIds, within } from './accounts.ts'
import { writeEntry } from './journal.ts'
import { claimableVat } from './vat.ts'

type Row = Selectable<DB['ledger.asset']>

/** Writing off and selling never pass each other. */
const ASSETS = 'ledger.assets'

/** What has been written off so far, whoever booked it: the months here and the opening figure. */
async function usedUp(ctx: Ctx, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map()
  const accounts = await accountIds(ctx)
  const { rows } = await sql<{ id: string; fils: number }>`
    select l.party_id as id, sum(l.credit_fils - l.debit_fils)::bigint as fils
      from ledger.line l
     where l.account_id = ${accounts.accumulated_depreciation} and l.party_id = any(${ids}::uuid[])
     group by l.party_id`.execute(ctx.tx)
  return new Map(rows.map((r) => [r.id, r.fils]))
}

export async function listAssets(ctx: Ctx): Promise<Asset[]> {
  within(ctx, 'ledger.view', null)
  const rows = await ctx.tx.selectFrom('ledger.asset').selectAll().orderBy('boughtOn', 'desc').execute()
  const used = await usedUp(
    ctx,
    rows.map((r) => r.id),
  )
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    branchId: r.branchId,
    boughtOn: r.boughtOn,
    costFils: r.costFils,
    monthlyFils: depreciationPlan(r)[0]?.fils ?? 0,
    valueFils: r.status === 'in_use' ? r.costFils - (used.get(r.id) ?? 0) : 0,
    months: r.months,
    status: r.status,
    disposedOn: r.disposedOn,
    proceedsFils: r.proceedsFils,
    saleNumber: r.saleNumber,
  }))
}

export async function addAsset(ctx: Ctx, input: AssetInput): Promise<void> {
  within(ctx, 'ledger.pay_suppliers', input.branchId)
  // What the owner paid or already had is booked for the company, whichever branch it stands in.
  if (input.paidFrom === 'owner_capital' || input.paidFrom === 'owned_before') {
    within(ctx, 'ledger.pay_suppliers', null)
  }
  await getBranch(ctx, input.branchId)
  const today = localDate(ctx.now)
  if (input.boughtOn > today) throw invalid('future_date', 'The date is in the future')
  const before = input.paidFrom === 'owned_before'
  // Nothing is claimed on something owned already: its VAT was dealt with when it was bought.
  const vatFils = before ? 0 : await claimableVat(ctx, input.vatFils, input.branchId)
  const costFils = input.grossFils - vatFils
  if (input.residualFils >= costFils) {
    throw invalid('residual_too_big', 'It cannot be worth more at the end than it cost')
  }
  const id = ctx.newId()
  const row = {
    id,
    companyId: ctx.companyId,
    branchId: input.branchId,
    name: input.name,
    boughtOn: input.boughtOn,
    costFils,
    vatFils,
    residualFils: input.residualFils,
    months: input.months,
    paidFrom: input.paidFrom,
    supplierName: input.supplierName ?? null,
    bookedFrom: before ? monthOf(today) : monthOf(input.boughtOn),
  }
  await ctx.tx.insertInto('ledger.asset').values(row).execute()
  const ids = await accountIds(ctx)
  const about = { partyId: id }
  if (before) {
    // Enters at its cost, less what the months before now have used of it.
    const used = depreciationPlan(row)
      .filter((p) => p.month < row.bookedFrom)
      .reduce((s, p) => s + p.fils, 0)
    await writeEntry(ctx, {
      sourceType: 'asset',
      sourceKey: id,
      date: today,
      memoKey: 'asset_opening',
      memo: { name: input.name },
      branchId: input.branchId,
      lines: [
        { accountId: ids.equipment, fils: costFils, ...about },
        { accountId: ids.accumulated_depreciation, fils: -used, ...about },
        { accountId: ids.opening, fils: used - costFils },
      ],
    })
  } else {
    const entryId = await writeEntry(
      ctx,
      {
        sourceType: 'asset',
        sourceKey: id,
        date: input.boughtOn,
        memoKey: 'asset_bought',
        memo: { name: input.name },
        branchId: input.branchId,
        lines: [
          { accountId: ids.equipment, fils: costFils, ...about },
          { accountId: ids.vat_input, fils: vatFils },
          {
            accountId: ids[input.paidFrom as Exclude<AssetInput['paidFrom'], 'owned_before'>],
            fils: -input.grossFils,
          },
        ],
      },
      true,
    )
    if (vatFils > 0) {
      await ctx.emit('ledger.expense_recorded', {
        sourceId: entryId as string,
        date: input.boughtOn,
        description: input.name,
        supplierName: input.supplierName ?? null,
        netFils: costFils,
        vatFils,
        paidInCashFils:
          input.paidFrom === 'petty_cash' || input.paidFrom === 'cash_safe' ? input.grossFils : 0,
      })
    }
  }
  await ctx.audit('ledger.asset_added', {
    entity: 'asset',
    entityId: id,
    details: { name: input.name, costFils },
  })
  await depreciate(ctx, today)
}

/** Books the share of every month that has begun. Runs daily; each month of an asset is booked once. */
export async function depreciate(ctx: Ctx, today: string): Promise<void> {
  await ctx.lock(ASSETS)
  const rows = await ctx.tx.selectFrom('ledger.asset').selectAll().where('status', '=', 'in_use').execute()
  if (rows.length === 0) return
  const ids = await accountIds(ctx)
  for (const asset of rows) {
    const plan = depreciationPlan(asset).filter((p) => p.month >= asset.bookedFrom)
    const booked = await bookedMonths(ctx, asset.id)
    let used = (await usedUp(ctx, [asset.id])).get(asset.id) ?? 0
    let left = plan.filter((p) => !booked.has(p.month)).length
    for (const { month } of plan) {
      if (booked.has(month)) continue
      const range = monthRange(month)
      if (range.from > today) break
      // An even share of what is still to be written off, so that a credit part way changes only the months to come.
      const fils = share(Math.max(0, asset.costFils - asset.residualFils - used), left)
      used += fils
      left -= 1
      if (fils === 0) continue
      await writeEntry(ctx, {
        sourceType: 'depreciation',
        sourceKey: `${asset.id}:${month}`,
        date: range.from,
        memoKey: 'depreciation',
        memo: { name: asset.name },
        branchId: asset.branchId,
        spread: range,
        lines: [
          { accountId: ids.depreciation, fils },
          { accountId: ids.accumulated_depreciation, fils: -fils, partyId: asset.id },
        ],
      })
    }
  }
}

const share = (total: number, parts: number) =>
  allocate(
    total,
    Array.from({ length: parts }, () => 1),
  )[0] ?? 0

async function bookedMonths(ctx: Ctx, assetId: string): Promise<Set<string>> {
  const rows = await ctx.tx
    .selectFrom('ledger.entry')
    .select('sourceKey')
    .where('sourceType', '=', 'depreciation')
    .where('sourceKey', 'like', `${assetId}:%`)
    .execute()
  return new Set(rows.map((r) => r.sourceKey.slice(assetId.length + 1)))
}

/** The asset made from one line of a bill has the same id on every server, so it is made and found once. */
const billAssetId = async (ctx: Ctx, billId: string, line: number): Promise<string> => {
  const { rows } = await sql<{ id: string }>`
    select platform.stable_id('ledger.asset', ${ctx.companyId}::text, ${billId}::text, ${String(line)}::text) as id`.execute(
    ctx.tx,
  )
  return rows[0]?.id as string
}

const creditedFils = async (ctx: Ctx, assetId: string) => {
  const { rows } = await sql<{ fils: number }>`
    select coalesce(sum(amount_fils), 0)::bigint as fils from ledger.asset_credit where asset_id = ${assetId}`.execute(
    ctx.tx,
  )
  return rows[0]?.fils ?? 0
}

/**
 * Takes what a supplier credited off an asset in use. Wear already booked beyond what is left is booked back; the rest
 * of the months carry the new figure.
 */
async function reduceAsset(ctx: Ctx, asset: Row, amountFils: number, date: string): Promise<void> {
  const ids = await accountIds(ctx)
  if (asset.status !== 'in_use') {
    // It has left the books already: what the supplier gives back for it is a gain.
    await writeEntry(ctx, {
      sourceType: 'asset_credit_late',
      sourceKey: `${asset.id}:${date}:${amountFils}`,
      date,
      memoKey: 'asset_credited',
      memo: { name: asset.name },
      branchId: asset.branchId,
      lines: [
        { accountId: ids.equipment, fils: amountFils, partyId: asset.id },
        { accountId: ids.asset_disposal, fils: -amountFils },
      ],
    })
    return
  }
  const costFils = Math.max(0, asset.costFils - amountFils)
  const used = (await usedUp(ctx, [asset.id])).get(asset.id) ?? 0
  const excess = Math.max(0, used - costFils)
  if (excess > 0) {
    await writeEntry(ctx, {
      sourceType: 'depreciation_credit',
      sourceKey: `${asset.id}:${costFils}`,
      date,
      memoKey: 'depreciation_back',
      memo: { name: asset.name },
      branchId: asset.branchId,
      lines: [
        { accountId: ids.accumulated_depreciation, fils: excess, partyId: asset.id },
        { accountId: ids.depreciation, fils: -excess },
      ],
    })
  }
  await ctx.tx
    .updateTable('ledger.asset')
    .set(
      costFils === 0
        ? { status: 'returned', disposedOn: date }
        : { costFils, residualFils: Math.min(asset.residualFils, costFils - 1) },
    )
    .where('id', '=', asset.id)
    .execute()
}

/**
 * Equipment on a supplier bill. The bill already booked it as equipment and as owed to the supplier: here it gets its
 * record and starts being written off, like equipment entered by hand.
 */
export async function assetsFromBill(ctx: Ctx, bill: EventPayload<'purchasing.bill_posted'>) {
  await ctx.lock(ASSETS)
  let added = false
  for (const [i, line] of bill.lines.entries()) {
    const billed = line.costFils ?? line.netFils
    if (!line.writeOffMonths || billed <= 0) continue
    const id = await billAssetId(ctx, bill.billId, i)
    // A credit that arrived before its bill has already said what comes off.
    const costFils = billed - (await creditedFils(ctx, id))
    if (costFils <= 0) continue
    await ctx.tx
      .insertInto('ledger.asset')
      .values({
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        name: `${line.description} (${bill.supplierName} ${bill.number})`.slice(0, 200),
        boughtOn: bill.date,
        costFils,
        vatFils: 0,
        months: line.writeOffMonths,
        paidFrom: 'supplier_bill',
        supplierName: bill.supplierName,
        bookedFrom: monthOf(bill.date),
      })
      .onConflict((c) => c.doNothing())
      .execute()
    added = true
  }
  // The months already begun are booked at once. A venue leaves that to the cloud, which does all of them each night.
  if (added && (await runsCompanyWork(ctx))) await depreciate(ctx, localDate(ctx.now))
}

/** Equipment credited back by the supplier is worth that much less. */
export async function assetsAfterCredit(ctx: Ctx, credit: EventPayload<'purchasing.supplier_credit_posted'>) {
  const billId = credit.billId
  if (!billId) return
  await ctx.lock(ASSETS)
  for (const line of credit.lines ?? []) {
    if (line.account !== 'equipment' || line.billLine === undefined || line.costFils <= 0) continue
    const assetId = await billAssetId(ctx, billId, line.billLine)
    const first = await ctx.tx
      .insertInto('ledger.assetCredit')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        assetId,
        creditId: credit.creditId,
        amountFils: line.costFils,
      })
      .onConflict((c) => c.columns(['companyId', 'creditId', 'assetId']).doNothing())
      .returning('id')
      .executeTakeFirst()
    if (!first) continue
    const asset = await ctx.tx
      .selectFrom('ledger.asset')
      .selectAll()
      .where('id', '=', assetId)
      .executeTakeFirst()
    if (asset) await reduceAsset(ctx, asset, line.costFils, credit.date)
  }
}

async function lockedAsset(ctx: Ctx, id: string): Promise<Row> {
  await ctx.lock(ASSETS)
  const row = await ctx.tx.selectFrom('ledger.asset').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Asset')
  return row
}

/**
 * A sale or scrapping may be recorded late. The wear of the months after it left is booked back, month by month, so that
 * no later month carries a cost for equipment that was gone.
 */
async function takeBackWear(ctx: Ctx, asset: Row, lastMonth: string): Promise<void> {
  const ids = await accountIds(ctx)
  for (const { month, fils } of depreciationPlan(asset)) {
    if (month <= lastMonth || month < asset.bookedFrom) continue
    const booked = await ctx.tx
      .selectFrom('ledger.entry')
      .select('id')
      .where('sourceType', '=', 'depreciation')
      .where('sourceKey', '=', `${asset.id}:${month}`)
      .executeTakeFirst()
    if (!booked) continue
    const range = monthRange(month)
    await writeEntry(ctx, {
      sourceType: 'depreciation_back',
      sourceKey: `${asset.id}:${month}`,
      date: range.from,
      memoKey: 'depreciation_back',
      memo: { name: asset.name },
      branchId: asset.branchId,
      spread: range,
      lines: [
        { accountId: ids.accumulated_depreciation, fils, partyId: asset.id },
        { accountId: ids.depreciation, fils: -fils },
      ],
    })
  }
}

/**
 * Takes an asset out of the books: its cost and what was written off go, money from a sale comes in, and the
 * difference is a loss or a gain.
 */
export async function disposeAsset(ctx: Ctx, id: string, input: DisposalInput): Promise<void> {
  const asset = await lockedAsset(ctx, id)
  within(ctx, 'ledger.pay_suppliers', asset.branchId)
  if (asset.status !== 'in_use') throw conflict('already_disposed', 'This was already sold or thrown away')
  const today = localDate(ctx.now)
  if (input.date > today) throw invalid('future_date', 'The date is in the future')
  if (input.date < asset.boughtOn) throw invalid('before_bought', 'That is before it was bought')
  const ids = await accountIds(ctx)
  await takeBackWear(ctx, asset, monthOf(input.date))
  const used = (await usedUp(ctx, [id])).get(id) ?? 0
  const sale = input.kind === 'sell' ? input : null
  const price = sale?.priceFils ?? 0
  const company = await entityAt(ctx, asset.branchId, input.date)
  // Selling used equipment is a supply like any other for a business registered for VAT.
  const vatFils = company.trn && sale ? extractVat(price).vatFils : 0
  // Numbered over the whole company: equipment is sold in the cloud only, one sale at a time.
  const saleNumber = sale
    ? `FA-${String(
        1 +
          Number(
            (
              await ctx.tx
                .selectFrom('ledger.asset')
                .select((eb) => eb.fn.countAll<number>().as('n'))
                .where('status', '=', 'sold')
                .executeTakeFirstOrThrow()
            ).n,
          ),
      ).padStart(6, '0')}`
    : null
  await writeEntry(
    ctx,
    {
      sourceType: 'asset_disposal',
      sourceKey: id,
      date: input.date,
      memoKey: sale ? 'asset_sold' : 'asset_scrapped',
      memo: { name: asset.name },
      branchId: asset.branchId,
      lines: [
        ...(sale ? [{ accountId: ids[sale.paidTo], fils: price }] : []),
        { accountId: ids.vat_output, fils: -vatFils },
        { accountId: ids.accumulated_depreciation, fils: used, partyId: id },
        { accountId: ids.equipment, fils: -asset.costFils, partyId: id },
        { accountId: ids.asset_disposal, fils: asset.costFils - used - (price - vatFils) },
      ],
    },
    true,
  )
  await ctx.tx
    .updateTable('ledger.asset')
    .set({
      status: sale ? 'sold' : 'scrapped',
      disposedOn: input.date,
      proceedsFils: sale ? price : null,
      proceedsVatFils: sale ? vatFils : null,
      saleNumber,
      buyerName: sale?.buyerName ?? null,
      buyerTrn: sale?.buyerTrn ?? null,
      buyerAddress: sale?.buyerAddress ?? null,
    })
    .where('id', '=', id)
    .execute()
  if (sale && saleNumber) {
    await ctx.emit('ledger.asset_sold', {
      assetId: id,
      number: saleNumber,
      date: input.date,
      buyerName: sale.buyerName,
      buyerTrn: sale.buyerTrn ?? null,
      netFils: price - vatFils,
      vatFils,
      emirate: (await getBranch(ctx, asset.branchId)).emirate,
      branchId: asset.branchId,
    })
  }
  await ctx.audit(sale ? 'ledger.asset_sold' : 'ledger.asset_scrapped', {
    entity: 'asset',
    entityId: id,
    details: { name: asset.name, priceFils: price },
  })
}

export async function assetSale(ctx: Ctx, id: string): Promise<AssetSale> {
  within(ctx, 'ledger.view', null)
  const asset = await ctx.tx.selectFrom('ledger.asset').selectAll().where('id', '=', id).executeTakeFirst()
  if (asset?.status !== 'sold') throw notFound('Sale')
  const company = await entityAt(ctx, asset.branchId, asset.disposedOn as string)
  const branch = await getBranch(ctx, asset.branchId)
  const total = asset.proceedsFils ?? 0
  const vat = asset.proceedsVatFils ?? 0
  return {
    number: asset.saleNumber as string,
    date: asset.disposedOn as string,
    name: asset.name,
    netFils: total - vat,
    vatFils: vat,
    totalFils: total,
    seller: {
      legalName: company.name,
      legalNameAr: company.nameAr,
      trn: company.trn,
      address: branch.address,
    },
    buyer: { name: asset.buyerName as string, trn: asset.buyerTrn, address: asset.buyerAddress },
  }
}
