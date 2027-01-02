import type { ReceivingBoard } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { listOrders } from './orders.ts'
import { listReceipts } from './receipts.ts'
import { buyables, listSuppliers } from './suppliers.ts'

const WAITING = ['approved', 'sent', 'partly_received']

/** All the receiving screen needs, for somebody who may receive but not buy. Money only for those who may see it. */
export async function receivingBoard(ctx: Ctx): Promise<ReceivingBoard> {
  const prices = ctx.can('purchasing.view')
  const money = (fils: number) => (prices ? fils : null)
  const orders = (await listOrders(ctx)).filter((o) => WAITING.includes(o.status))
  const { ingredients, banned, lapsedSuppliers } = await buyables(ctx)
  return {
    prices,
    banned,
    lapsedSuppliers,
    suppliers: (await listSuppliers(ctx)).map(({ id, name, nameAr }) => ({ id, name, nameAr })),
    ingredients,
    orders: orders.map((o) => ({
      id: o.id,
      number: o.number,
      supplierId: o.supplierId,
      supplierName: o.supplierName,
      supplierNameAr: o.supplierNameAr,
      lines: o.lines.map((l) => ({
        id: l.id,
        ingredientId: l.ingredientId,
        packName: l.packName,
        packQty: l.packQty,
        packs: l.packs,
        receivedQty: l.receivedQty,
        priceFils: money(l.priceFils),
      })),
    })),
    receipts: (await listReceipts(ctx)).slice(0, 20).map((r) => ({
      id: r.id,
      supplierName: r.supplierName,
      supplierNameAr: r.supplierNameAr,
      number: r.number,
      receivedOn: r.receivedOn,
      // A delivery note shows what the venue pays.
      photoFileId: prices ? r.photoFileId : null,
      billed: r.billed,
      valueFils: money(r.valueFils),
      lines: r.lines.map((l) => ({
        name: l.ingredientName,
        nameAr: l.ingredientNameAr,
        packName: l.packName,
        packs: l.packs + l.freePacks,
        refusedPacks: l.refusedPacks,
        refuseReason: l.refuseReason,
        consigned: l.consigned,
      })),
    })),
  }
}
