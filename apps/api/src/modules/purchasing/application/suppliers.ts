import {
  type EventPayload,
  PLASTIC_ITEMS,
  type Supplier,
  SupplierInput,
  type SupplierPrice,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { plasticBan } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { needsBatch } from '../domain/batches.ts'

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
    (await listSuppliers(ctx)).filter((s) => s.status === 'active').map((s) => [s.name.toLowerCase(), s]),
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
    const rule = item && !i.recycled ? plasticBan(item, branch.emirate, day) : undefined
    return rule
      ? [
          {
            ingredientId: i.id,
            since: rule.validFrom,
            scope: rule.emirate ? ('emirate' as const) : ('uae' as const),
            source: rule.source,
          },
        ]
      : []
  })
  return { ingredients: all.map((i) => ({ ...i, traceable: needsBatch(i) })), banned }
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
