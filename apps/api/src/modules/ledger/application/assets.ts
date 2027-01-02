import type { Asset, AssetInput, AssetSale, DisposalInput } from '@mubinflow/contracts'
import { extractVat, localDate } from '@mubinflow/core'
import type { Selectable } from 'kysely'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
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
  await getBranch(ctx, input.branchId)
  const today = localDate(ctx.now)
  if (input.boughtOn > today) throw invalid('future_date', 'The date is in the future')
  const before = input.paidFrom === 'owned_before'
  // Nothing is claimed on something owned already: its VAT was dealt with when it was bought.
  const vatFils = before ? 0 : await claimableVat(ctx, input.vatFils)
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
    for (const { month, fils } of depreciationPlan(asset)) {
      if (month < asset.bookedFrom) continue
      const range = monthRange(month)
      if (range.from > today) break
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
  const company = await getCompany(ctx)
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
  const company = await getCompany(ctx)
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
      legalName: company.legalName,
      legalNameAr: company.legalNameAr,
      trn: company.trn,
      address: branch.address,
    },
    buyer: { name: asset.buyerName as string, trn: asset.buyerTrn, address: asset.buyerAddress },
  }
}
