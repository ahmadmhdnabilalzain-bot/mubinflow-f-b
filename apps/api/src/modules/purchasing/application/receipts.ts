import type { Emirate, EventPayload, PurchaseOrder, Receipt, ReceiptInput } from '@mubinflow/contracts'
import { formatAed, localDate, priceAtPack } from '@mubinflow/core'
import { receivingRange, supplierApprovalBlocks, supplierLicence } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { hasFile, protectFile } from '../../../platform/files.ts'
import { askIfSaved, mayRepeat, savedSince } from '../../../platform/sent-again.ts'
import { getBranch } from '../../identity/index.ts'
import { assertStorable, ingredientIndex, refuseUnderAgeAlcohol } from '../../stock/index.ts'
import { priceOfPacks, qtyOf } from '../domain/amounts.ts'
import { needsBatch, ownBatchCode } from '../domain/batches.ts'
import { bannedGoods } from './banned.ts'
import { deliveryPrices } from './delivery-prices.ts'
import { listOrders } from './orders.ts'
import { getSupplier } from './suppliers.ts'

type Input = z.output<typeof ReceiptInput>

/** The delivery already saved under this key, as it was saved. */
async function savedBefore(ctx: Ctx, sendingKey: string) {
  await ctx.lock(`purchasing.sending:${sendingKey}`)
  const found = await ctx.tx
    .selectFrom('purchasing.receipt')
    .select(['id', 'number', 'valueFils', 'createdAt'])
    .where('sendingKey', '=', sendingKey)
    .executeTakeFirst()
  if (!found) return null
  const lines = await ctx.tx
    .selectFrom('purchasing.receiptLine')
    .select(['id', 'ingredientName', 'packName', 'packs'])
    .where('receiptId', '=', found.id)
    .orderBy('position')
    .execute()
  return {
    id: found.id,
    valueFils: found.valueFils,
    lineIds: lines.map((l) => l.id),
    already: {
      at: found.createdAt,
      number: found.number,
      lines: lines.map((l) => `${l.packs / 1_000} × ${l.packName}: ${l.ingredientName}`),
    },
  }
}

/** The goods of a delivery in one line, to tell whether another is equal. The price may have been corrected. */
const goodsOf = (
  lines: readonly {
    ingredientId: string
    packName: string
    packs: number
    freePacks: number
    refusedPacks: number
  }[],
) =>
  lines
    .map((l) => [l.ingredientId, l.packName, l.packs, l.freePacks, l.refusedPacks].join(' '))
    .sort()
    .join()

/** Asks when an equal delivery of the last minutes is news to the screen that sends. */
async function askAboutEqual(ctx: Ctx, input: Input) {
  if (!mayRepeat(input)) return
  const recent = await ctx.tx
    .selectFrom('purchasing.receipt')
    .select(['id', 'sendingKey', 'createdAt as at', 'receivedByName as by'])
    .where('branchId', '=', ctx.branch)
    .where('supplierId', '=', input.supplierId)
    .where('orderId', input.orderId ? '=' : 'is', input.orderId ?? null)
    .where('createdAt', '>=', savedSince(ctx))
    .orderBy('createdAt', 'desc')
    .execute()
  if (recent.length === 0) return
  const lines = await ctx.tx
    .selectFrom('purchasing.receiptLine')
    .select(['receiptId', 'ingredientId', 'packName', 'packs', 'freePacks', 'refusedPacks'])
    .where(
      'receiptId',
      'in',
      recent.map((r) => r.id),
    )
    .execute()
  const linesOf = Map.groupBy(lines, (l) => l.receiptId)
  const goods = goodsOf(input.lines)
  askIfSaved(
    input,
    recent.filter((r) => goodsOf(linesOf.get(r.id) ?? []) === goods),
  )
}

/** Records what actually arrived and tells stock. Orders move to partly or fully received. */
export async function receive(
  ctx: Ctx,
  input: Input,
  /**
   * came: the day the goods arrived, when that is not today. billed: the prices are the bill's own, where a line of
   * nothing is written down by the supplier.
   */
  options: { checkTemperature: boolean; came?: string; billed?: boolean } = { checkTemperature: true },
) {
  // Before anything is judged: the order may have moved on because of this very delivery.
  const before = input.sendingKey ? await savedBefore(ctx, input.sendingKey) : null
  if (before) return before
  await askAboutEqual(ctx, input)
  const supplier = await getSupplier(ctx, input.supplierId)
  let orderLines = new Map<string, PurchaseOrder['lines'][number]>()
  let orderNumber = 0
  if (input.orderId) {
    const order = await ctx.tx
      .selectFrom('purchasing.order')
      .select(['status', 'supplierId'])
      .where('id', '=', input.orderId)
      .where('branchId', '=', ctx.branch)
      .forUpdate()
      .executeTakeFirst()
    if (!order || order.supplierId !== input.supplierId) throw notFound('Order')
    if (!['approved', 'sent', 'partly_received'].includes(order.status)) {
      throw conflict('order_state', 'This order is not waiting for a delivery')
    }
    const [found] = await listOrders(ctx, input.orderId)
    orderLines = new Map(found?.lines.map((l) => [l.id, l]))
    orderNumber = found?.number ?? 0
  }
  const asked = [...input.lines, ...orderLines.values()].map((l) => l.ingredientId)
  const ingredients = new Map((await ingredientIndex(ctx, [...new Set(asked)])).map((i) => [i.id, i]))
  await assertStorable(
    ctx,
    input.lines.map((l) => l.ingredientId),
  )
  // Taking a delivery in at the door is handling it; typing its bill later is not.
  if (options.checkTemperature) {
    await refuseUnderAgeAlcohol(
      ctx,
      input.lines.map((l) => l.ingredientId),
    )
  }
  const day = localDate(ctx.now)
  const { emirate } = await getBranch(ctx)
  // A delivery checked at the door. A bill typed later records what already happened.
  const licence = supplierLicence(supplier.licenceExpiresOn, emirate, day)
  const takesGoods = input.lines.some((l) => l.packs > 0 || l.freePacks > 0)
  const unapproved = supplierApprovalBlocks(supplier.approval, emirate, day)
  if (options.checkTemperature && unapproved && takesGoods) {
    if (!input.licenceOverride || !ctx.can('purchasing.approve_order')) {
      throw invalid('supplier_not_approved', `${supplier.name} is not an approved supplier`, {
        name: supplier.name,
      })
    }
    await ctx.audit('purchasing.unapproved_supplier_accepted', {
      entity: 'supplier',
      entityId: supplier.id,
      details: { approval: supplier.approval, reason: input.licenceOverride },
    })
  }
  if (options.checkTemperature && licence.blocks && takesGoods) {
    if (!input.licenceOverride || !ctx.can('purchasing.approve_order')) {
      throw invalid('supplier_licence_lapsed', `The licence of ${supplier.name} has run out`, {
        name: supplier.name,
      })
    }
    await ctx.audit('purchasing.lapsed_supplier_accepted', {
      entity: 'supplier',
      entityId: supplier.id,
      details: { reason: input.licenceOverride },
    })
  }
  const deviations: EventPayload<'purchasing.goods_deviation'>['lines'] = []
  // Somebody who may not see prices does not set them either.
  const known = ctx.can('purchasing.view')
    ? null
    : await deliveryPrices(ctx, input.supplierId, input.lines, orderLines)
  const lines = input.lines.map((line, i) => {
    const ingredient = ingredients.get(line.ingredientId)
    if (!ingredient) throw notFound('Ingredient')
    const ordered = line.orderLineId ? orderLines.get(line.orderLineId)?.ingredientId : undefined
    if (line.orderLineId && !ordered) throw notFound('Order line')
    // A substitute counts towards the ordered line, so it has to be measured the same way.
    if (ordered && ingredients.get(ordered)?.baseUnit !== ingredient.baseUnit) {
      throw invalid('substitute_unit', `${ingredient.name} is not measured like what was ordered`, {
        name: ingredient.name,
      })
    }
    if (line.packs === 0 && line.freePacks === 0 && line.refusedPacks === 0)
      throw invalid('nothing_received', `${ingredient.name}: enter how much arrived`, {
        name: ingredient.name,
      })
    if (line.refusedPacks > 0 && !line.refuseReason) throw invalid('refuse_reason', 'Say why it was refused')
    if (line.packs > 0 && line.expiresOn && line.expiresOn < day && !input.note) {
      throw invalid('already_expired', `${ingredient.name} is past its date. Refuse it, or write why`, {
        name: ingredient.name,
      })
    }
    if (options.checkTemperature && line.packs > 0 && ingredient.storage !== 'ambient') {
      if (line.temperatureTenthC === null || line.temperatureTenthC === undefined) {
        throw invalid('temperature_needed', `${ingredient.name}: measure the temperature`, {
          name: ingredient.name,
        })
      }
      const range = receivingRange(ingredient.storage, day, emirate)
      if (range && line.temperatureTenthC > range.maxTenthC && !input.note) {
        throw invalid('too_warm', `${ingredient.name} is too warm. Refuse it, or write why it was accepted`, {
          name: ingredient.name,
        })
      }
      if (range?.minTenthC !== undefined && line.temperatureTenthC < range.minTenthC && !input.note) {
        throw invalid('too_cold', `${ingredient.name} is too cold. Refuse it, or write why it was accepted`, {
          name: ingredient.name,
        })
      }
    }
    if (options.checkTemperature) {
      const about = {
        lineNo: input.lines.indexOf(line),
        ingredientName: ingredient.name,
        temperatureTenthC: line.temperatureTenthC ?? null,
        batchCode: line.batchCode || null,
      }
      if (line.refusedPacks > 0) {
        deviations.push({ ...about, problem: 'refused', note: line.refuseReason ?? null })
      }
      if (line.packs > 0) {
        const range =
          ingredient.storage === 'chilled' || ingredient.storage === 'frozen'
            ? receivingRange(ingredient.storage, day, emirate)
            : undefined
        const temp = line.temperatureTenthC
        if (range && temp !== null && temp !== undefined) {
          if (temp > range.maxTenthC)
            deviations.push({ ...about, problem: 'too_warm', note: input.note ?? null })
          if (range.minTenthC !== undefined && temp < range.minTenthC) {
            deviations.push({ ...about, problem: 'too_cold', note: input.note ?? null })
          }
        }
        if (line.expiresOn && line.expiresOn < day) {
          deviations.push({ ...about, problem: 'expired', note: input.note ?? null })
        }
        if (licence.lapsed) {
          deviations.push({ ...about, problem: 'supplier_licence', note: input.licenceOverride ?? null })
        }
      }
    }
    // Nothing paid for on this line: free or sent back, so there is no price to ask for.
    const priceFils = known ? (known[i] ?? 0) : (line.priceFils ?? (line.packs === 0 ? 0 : null))
    // Goods taken in at nothing raise the stock and lower what it cost: a free delivery is counted as free packs.
    if (priceFils === null || (priceFils === 0 && line.packs > 0 && !known && !options.billed)) {
      throw invalid('price_needed', `${ingredient.name}: enter the price`, { name: ingredient.name })
    }
    return {
      ...line,
      priceFils,
      ingredient,
      qty: qtyOf(line.packQty, line.packs + line.freePacks),
      valueFils: priceOfPacks(priceFils, line.packs),
    }
  })
  // After the lines are known to make sense, so that a wrong entry is said first.
  if (options.checkTemperature) await checkBanned(ctx, input, ingredients, emirate, day)
  // A delivery note shows what the venue pays its suppliers.
  // Taken in the cloud for a branch with its own server, the picture may not have reached that server yet.
  if (input.photoFileId && (await hasFile(ctx, input.photoFileId))) {
    await protectFile(ctx, input.photoFileId, 'purchasing.view')
  }
  const id = ctx.newId()
  const number = await ctx.nextNumber('purchasing.receipt')
  for (const [i, line] of lines.entries()) {
    if (line.packs === 0 || line.batchCode || line.expiresOn || !needsBatch(line.ingredient)) continue
    line.batchCode = ownBatchCode(number, i)
  }
  // Goods on consignment are owed only once used, so the delivery is worth nothing in the books.
  const valueFils = lines.reduce((s, l) => s + (l.consigned ? 0 : l.valueFils), 0)
  await ctx.tx
    .insertInto('purchasing.receipt')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      number,
      supplierId: input.supplierId,
      orderId: input.orderId ?? null,
      reference: input.reference ?? null,
      photoFileId: input.photoFileId ?? null,
      note: input.note ?? null,
      receivedOn: options.came ?? day,
      valueFils,
      receivedByName: ctx.actor.name,
      sendingKey: input.sendingKey ?? null,
    })
    .execute()
  const lineIds = lines.map(() => ctx.newId())
  await ctx.tx
    .insertInto('purchasing.receiptLine')
    .values(
      lines.map((l, position) => ({
        id: lineIds[position] ?? ctx.newId(),
        companyId: ctx.companyId,
        receiptId: id,
        orderLineId: l.orderLineId ?? null,
        ingredientId: l.ingredientId,
        ingredientName: l.ingredient.name,
        ingredientNameAr: l.ingredient.nameAr,
        packName: l.packName,
        packQty: l.packQty,
        packs: l.packs,
        priceFils: l.priceFils,
        valueFils: l.valueFils,
        batchCode: l.batchCode || null,
        expiresOn: l.expiresOn ?? null,
        temperatureTenthC: l.temperatureTenthC ?? null,
        refusedPacks: l.refusedPacks,
        refuseReason: l.refuseReason ?? null,
        freePacks: l.freePacks,
        consigned: l.consigned,
        position,
      })),
    )
    .execute()

  if (input.orderId) {
    const [order] = await listOrders(ctx, input.orderId)
    const complete = order?.lines.every((l) => l.receivedQty >= qtyOf(l.packQty, l.packs))
    await ctx.tx
      .updateTable('purchasing.order')
      .set({ status: complete ? 'received' : 'partly_received' })
      .where('id', '=', input.orderId)
      .execute()
  }
  const accepted = lines.filter((l) => l.qty > 0)
  if (accepted.length > 0) {
    await ctx.emit('purchasing.goods_received', {
      receiptId: id,
      supplierId: input.supplierId,
      supplierName: supplier.name,
      supplierNameAr: supplier.nameAr,
      receivedOn: options.came ?? day,
      valueFils,
      lines: accepted.map((l) => ({
        ingredientId: l.ingredientId,
        qty: l.qty,
        // Stock and food safety know the batch by the same number.
        batchId: l.batchCode || l.expiresOn ? ctx.newId() : null,
        batchCode: l.batchCode || null,
        expiresOn: l.expiresOn ?? null,
        temperatureTenthC: l.temperatureTenthC ?? null,
        valueFils: l.valueFils,
        ...(l.consigned ? { consigned: true } : {}),
        ingredientName: l.ingredient.name,
        ingredientNameAr: l.ingredient.nameAr,
        baseUnit: l.ingredient.baseUnit,
        storage: l.ingredient.storage,
      })),
    })
  }
  if (deviations.length > 0) {
    await ctx.emit('purchasing.goods_deviation', {
      receiptId: id,
      supplierId: input.supplierId,
      supplierName: supplier.name,
      receivedOn: options.came ?? day,
      lines: deviations,
    })
  }
  const unlikeOrder = lines.flatMap((l) => {
    const ordered = l.orderLineId ? orderLines.get(l.orderLineId) : undefined
    if (!ordered || l.packs === 0) return []
    const was = priceAtPack(ordered, l.packQty)
    return was === l.priceFils
      ? []
      : [`${l.ingredient.name} AED ${formatAed(was)} → AED ${formatAed(l.priceFils)}`]
  })
  if (unlikeOrder.length > 0) {
    await ctx.notify({
      kind: 'purchasing.price_differs',
      params: { number: orderNumber, supplier: supplier.name, prices: unlikeOrder.join(', ') },
      link: '/purchasing/receive',
      permission: 'purchasing.approve_order',
      branchId: ctx.branch,
      dedupeKey: `purchasing.price_differs:${id}`,
    })
  }
  await ctx.audit('purchasing.goods_received', { entity: 'receipt', entityId: id, details: { valueFils } })
  await ctx.live('purchasing')
  return { id, valueFils, lineIds, already: undefined }
}

export async function listReceipts(ctx: Ctx): Promise<Receipt[]> {
  const receipts = await ctx.tx
    .selectFrom('purchasing.receipt as r')
    .innerJoin('purchasing.supplier as s', 's.id', 'r.supplierId')
    .select([
      'r.id',
      'r.number',
      'r.supplierId',
      's.name as supplierName',
      's.nameAr as supplierNameAr',
      's.nameAr as supplierNameAr',
      'r.orderId',
      'r.reference',
      'r.photoFileId',
      'r.receivedOn',
      'r.valueFils',
    ])
    .where('r.branchId', '=', ctx.branch)
    .orderBy('r.createdAt', 'desc')
    .orderBy('r.number', 'desc')
    .limit(100)
    .execute()
  if (receipts.length === 0) return []
  const lines = await ctx.tx
    .selectFrom('purchasing.receiptLine as l')
    .leftJoin('purchasing.billLine as b', 'b.receiptLineId', 'l.id')
    .leftJoin('purchasing.orderLine as o', 'o.id', 'l.orderLineId')
    .selectAll('l')
    .select([
      'b.id as billLineId',
      'o.ingredientId as orderedId',
      'o.ingredientName as orderedName',
      'o.ingredientNameAr as orderedNameAr',
    ])
    .where(
      'l.receiptId',
      'in',
      receipts.map((r) => r.id),
    )
    .orderBy('l.position')
    .execute()
  const linesOf = Map.groupBy(lines, (l) => l.receiptId)
  return receipts.map((r) => {
    const own = linesOf.get(r.id) ?? []
    return {
      ...r,
      // Consigned goods are billed as they are used, not with their delivery.
      billed: own.filter((l) => l.packs > 0 && !l.consigned).every((l) => l.billLineId !== null),
      lines: own.map(({ orderedId, orderedName, orderedNameAr, ...l }) => {
        const other = orderedId !== null && orderedId !== l.ingredientId
        return { ...l, insteadOf: other ? orderedName : null, insteadOfAr: other ? orderedNameAr : null }
      }),
    }
  })
}

/**
 * Stops a banned single-use item at the door, unless its order was already allowed or somebody who may approve
 * orders takes it now and says why. A bill typed later records what already happened and is not stopped.
 */
async function checkBanned(
  ctx: Ctx,
  input: z.output<typeof ReceiptInput>,
  ingredients: ReadonlyMap<string, Awaited<ReturnType<typeof ingredientIndex>>[number]>,
  emirate: Emirate,
  day: string,
): Promise<void> {
  const arrived = input.lines.filter((l) => l.packs > 0 || l.freePacks > 0)
  const banned = bannedGoods(
    arrived.flatMap((l) => ingredients.get(l.ingredientId) ?? []),
    emirate,
    day,
  )
  if (banned.length === 0) return
  const allowed = input.orderId
    ? await ctx.tx
        .selectFrom('purchasing.order as o')
        .innerJoin('purchasing.orderLine as l', 'l.orderId', 'o.id')
        .select('l.ingredientId')
        .where('o.id', '=', input.orderId)
        .where('o.bannedApprovedBy', 'is not', null)
        .execute()
    : []
  const unasked = banned.find((b) => !allowed.some((a) => a.ingredientId === b.id))
  if (!unasked) return
  if (!input.bannedOverride || !ctx.can('purchasing.approve_order')) {
    throw invalid('banned_single_use', `${unasked.name} is banned here`, { name: unasked.name })
  }
  await ctx.audit('purchasing.banned_goods_accepted', {
    entity: 'supplier',
    entityId: input.supplierId,
    details: { item: unasked.name, reason: input.bannedOverride },
  })
}
