import {
  type EventPayload,
  PLASTIC_ITEMS,
  type PriceComparison,
  type Supplier,
  SupplierInput,
  type SupplierPrice,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { plasticBan, supplierApprovalBlocks, supplierLicence } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { needsBatch } from '../domain/batches.ts'
import { endSupplierLink } from './links.ts'
import { preferences } from './preferences.ts'

const toSupplier = (r: Record<string, unknown>) => r as unknown as Supplier

export async function listSuppliers(ctx: Ctx): Promise<Supplier[]> {
  return (await ctx.tx.selectFrom('purchasing.supplier').selectAll().orderBy('name').execute()).map(
    toSupplier,
  )
}

export async function getSupplier(ctx: Ctx, id: string): Promise<Supplier> {
  const row = await ctx.tx
    .selectFrom('purchasing.supplier')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Supplier')
  return toSupplier(row)
}

export async function saveSupplier(
  ctx: Ctx,
  id: string,
  input: z.output<typeof SupplierInput>,
): Promise<Supplier> {
  await ctx.lock('purchasing.suppliers')
  const same = await ctx.tx
    .selectFrom('purchasing.supplier')
    .select('id')
    .where((eb) => eb(eb.fn('lower', ['name']), '=', input.name.toLowerCase()))
    .where('status', '=', 'active')
    .where('id', '!=', id)
    .executeTakeFirst()
  if (same && input.status === 'active')
    throw conflict('supplier_exists', 'There is already a supplier with this name')
  const values = {
    ...input,
    nameAr: input.nameAr || null,
    trn: input.trn || null,
    licenceNo: input.licenceNo || null,
    licenceExpiresOn: input.licenceExpiresOn || null,
    contactName: input.contactName || null,
    phone: input.phone || null,
    email: input.email || null,
  }
  await ctx.tx
    .insertInto('purchasing.supplier')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  if (input.status === 'archived') await endSupplierLink(ctx, id)
  await ctx.audit('purchasing.supplier_saved', {
    entity: 'supplier',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('purchasing', { branchId: null })
  return getSupplier(ctx, id)
}

export async function importSuppliers(ctx: Ctx, rows: Record<string, unknown>[]) {
  const existing = new Map(
    (await listSuppliers(ctx))
      .filter((s) => s.status === 'active')
      .flatMap((s) => [s.nameAr, s.name].flatMap((name) => (name ? [[name.toLowerCase(), s] as const] : []))),
  )
  const result = { created: 0, updated: 0 }
  for (const row of rows) {
    const input = SupplierInput.parse(row)
    const found = existing.get(input.name.toLowerCase())
    // Empty cells keep what is already known.
    const given = Object.fromEntries(
      Object.entries(row).filter(([, v]) => v !== null && v !== undefined && v !== ''),
    )
    const saved = await saveSupplier(
      ctx,
      found?.id ?? ctx.newId(),
      SupplierInput.parse({ ...found, ...given }),
    )
    existing.set(saved.name.toLowerCase(), saved)
    result[found ? 'updated' : 'created'] += 1
  }
  return result
}

export async function priceHistory(ctx: Ctx, supplierId: string): Promise<SupplierPrice[]> {
  await getSupplier(ctx, supplierId)
  const rows = await ctx.tx
    .selectFrom('purchasing.price')
    .select(['id', 'ingredientId', 'packName', 'packQty', 'priceFils', 'validFrom'])
    .where('supplierId', '=', supplierId)
    .orderBy('recordedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(500)
    .execute()
  const names = new Map(
    (await ingredientIndex(ctx, [...new Set(rows.map((r) => r.ingredientId))])).map((i) => [i.id, i.name]),
  )
  return rows.map((r) => ({ ...r, ingredientName: names.get(r.ingredientId) ?? '' }))
}

/** What each supplier still in use asks for an ingredient, by their newest price. Biggest saving first. */
export async function priceComparison(ctx: Ctx): Promise<PriceComparison[]> {
  const newest = await ctx.tx
    .selectFrom('purchasing.price as p')
    .innerJoin('purchasing.supplier as s', 's.id', 'p.supplierId')
    .distinctOn(['p.ingredientId', 'p.supplierId', 'p.packName'])
    .select([
      'p.ingredientId',
      'p.supplierId',
      'p.packName',
      'p.packQty',
      'p.priceFils',
      'p.validFrom',
      's.name as supplierName',
      's.nameAr as supplierNameAr',
    ])
    .where('s.status', '=', 'active')
    .orderBy('p.ingredientId')
    .orderBy('p.supplierId')
    .orderBy('p.packName')
    .orderBy('p.recordedAt', 'desc')
    .execute()
  const ingredients = new Map(
    (await ingredientIndex(ctx, [...new Set(newest.map((p) => p.ingredientId))]))
      .filter((i) => i.status === 'active')
      .map((i) => [i.id, i]),
  )
  const out = [...Map.groupBy(newest, (p) => p.ingredientId)].flatMap(([ingredientId, rows]) => {
    const ingredient = ingredients.get(ingredientId)
    if (!ingredient) return []
    // Pieces are priced one by one, weight and volume by the kilogram or litre.
    const per = ingredient.baseUnit === 'pc' ? 1_000 : 1_000_000
    const priced = rows.map((p) => ({ ...p, unit: (p.priceFils * per) / p.packQty }))
    // Of a supplier's pack sizes, the one that comes out cheapest.
    const best = [...Map.groupBy(priced, (p) => p.supplierId).values()]
      .flatMap((own) => own.toSorted((a, b) => a.unit - b.unit).slice(0, 1))
      .sort((a, b) => a.unit - b.unit)
    const cheapest = best[0]?.unit ?? 0
    return [
      {
        ingredientId,
        name: ingredient.name,
        nameAr: ingredient.nameAr ?? null,
        baseUnit: ingredient.baseUnit,
        offers: best.map((p) => ({
          supplierId: p.supplierId,
          supplierName: p.supplierName,
          supplierNameAr: p.supplierNameAr,
          packName: p.packName,
          packQty: p.packQty,
          priceFils: p.priceFils,
          since: p.validFrom,
          unitFils: Math.round(p.unit),
          overBp: cheapest > 0 ? Math.round(((p.unit - cheapest) * 10_000) / cheapest) : 0,
        })),
      },
    ]
  })
  const chosen = await preferences(ctx, [...ingredients.keys()])
  const spread = (c: (typeof out)[number]) => c.offers.at(-1)?.overBp ?? 0
  return out
    .sort((a, b) => spread(b) - spread(a) || a.name.localeCompare(b.name))
    .map((c) => ({
      ...c,
      preferredId: chosen.get(c.ingredientId)?.preferredId ?? null,
      backupId: chosen.get(c.ingredientId)?.backupId ?? null,
    }))
}

export async function addPrice(
  ctx: Ctx,
  supplierId: string,
  price: { ingredientId: string; packName: string; packQty: number; priceFils: number },
) {
  await getSupplier(ctx, supplierId)
  const [ingredient] = await ingredientIndex(ctx, [price.ingredientId])
  if (!ingredient) throw notFound('Ingredient')
  await insertPrice(ctx, supplierId, price)
  await ctx.audit('purchasing.price_saved', { entity: 'supplier', entityId: supplierId, details: price })
  await ctx.live('purchasing', { branchId: null })
  return { ok: true as const }
}

/** Only a change is worth a new line in the history. */
export async function insertPrice(
  ctx: Ctx,
  supplierId: string,
  price: { ingredientId: string; packName: string; packQty: number; priceFils: number },
): Promise<void> {
  const last = await ctx.tx
    .selectFrom('purchasing.price')
    .select(['priceFils', 'packQty'])
    .where('supplierId', '=', supplierId)
    .where('ingredientId', '=', price.ingredientId)
    .where('packName', '=', price.packName)
    .orderBy('recordedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  if (last && last.priceFils === price.priceFils && last.packQty === price.packQty) return
  await ctx.tx
    .insertInto('purchasing.price')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      supplierId,
      ingredientId: price.ingredientId,
      packName: price.packName,
      packQty: price.packQty,
      priceFils: price.priceFils,
      validFrom: localDate(ctx.now),
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
}

/** What can be bought, and what of it the plastics rules ban in this emirate. */
export async function buyables(ctx: Ctx) {
  const branch = await getBranch(ctx)
  const day = localDate(ctx.now)
  const all = (await ingredientIndex(ctx)).filter((i) => i.status === 'active' && i.kind === 'bought')
  const banned = all.flatMap((i) => {
    const item = PLASTIC_ITEMS.find((p) => p === i.plasticItem)
    const rule = item && !i.recycled ? plasticBan(item, branch.emirate, day, i.thicknessMicrons) : undefined
    return rule
      ? [
          {
            ingredientId: i.id,
            since: rule.validFrom,
            scope: rule.emirate ? ('emirate' as const) : ('uae' as const),
            source: rule.source,
            ...(rule.underMicrons === undefined
              ? {}
              : { underMicrons: rule.underMicrons, thicknessUnknown: i.thicknessMicrons === null }),
          },
        ]
      : []
  })
  const lapsedSuppliers = (await listSuppliers(ctx)).flatMap((s) => {
    const licence = supplierLicence(s.licenceExpiresOn, branch.emirate, day)
    const unapproved = supplierApprovalBlocks(s.approval, branch.emirate, day)
    const lapsed = s.licenceExpiresOn !== null && licence.lapsed
    return lapsed || s.approval !== 'approved'
      ? [
          {
            supplierId: s.id,
            expiredOn: lapsed ? s.licenceExpiresOn : null,
            approval: s.approval,
            blocks: licence.blocks || unapproved,
          },
        ]
      : []
  })
  // Filled in for whoever types a delivery or an order by hand.
  const asked = ctx.can('purchasing.view')
    ? await ctx.tx
        .selectFrom('purchasing.price')
        .distinctOn(['ingredientId', 'supplierId'])
        .select(['ingredientId', 'supplierId', 'packName', 'packQty', 'priceFils'])
        .orderBy('ingredientId')
        .orderBy('supplierId')
        .orderBy('recordedAt', 'desc')
        .execute()
    : []
  const pricesOf = Map.groupBy(asked, (p) => p.ingredientId)
  return {
    ingredients: all.map((i) => ({
      ...i,
      traceable: needsBatch(i),
      prices: (pricesOf.get(i.id) ?? []).map(({ ingredientId, ...p }) => p),
    })),
    banned,
    lapsedSuppliers,
  }
}

/** Once a morning: supplier licences that run out within a month. */
export async function alertLicences(ctx: Ctx): Promise<void> {
  const soon = localDate(new Date(ctx.now.getTime() + 30 * 86_400_000))
  const rows = await ctx.tx
    .selectFrom('purchasing.supplier')
    .select(['id', 'name', 'licenceExpiresOn'])
    .where('status', '=', 'active')
    .where('licenceExpiresOn', '<=', soon)
    .execute()
  for (const row of rows) {
    await ctx.notify({
      kind: 'purchasing.licence_expiring',
      severity: 'warning',
      branchId: null,
      params: { name: row.name, date: row.licenceExpiresOn ?? '' },
      link: '/purchasing/suppliers',
      permission: 'purchasing.suppliers',
      dedupeKey: `purchasing.licence:${row.id}:${row.licenceExpiresOn}`,
    })
  }
}

/** Two ingredients became one: price lists and what was learned from bills now mean the keeper. */
export async function onIngredientsJoined(ctx: Ctx, event: EventPayload<'stock.ingredients_joined'>) {
  const latest = await ctx.tx
    .selectFrom('purchasing.price')
    .distinctOn(['supplierId', 'packName'])
    .select(['supplierId', 'packName', 'packQty', 'priceFils'])
    .where('ingredientId', '=', event.fromId)
    .orderBy('supplierId')
    .orderBy('packName')
    .orderBy('recordedAt', 'desc')
    .execute()
  for (const price of latest) {
    await insertPrice(ctx, price.supplierId, { ...price, ingredientId: event.toId })
  }
  await ctx.tx
    .updateTable('purchasing.lineAlias')
    .set({ ingredientId: event.toId })
    .where('ingredientId', '=', event.fromId)
    .execute()
  await ctx.live('purchasing', { branchId: null })
}
