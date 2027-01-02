import type { Scanned } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { itemByBarcode } from '../../catalog/index.ts'
import { readWeightBarcode } from '../domain/barcode.ts'

/** A packed product's own barcode, or a label from the scale with the weight in it. */
export async function scanned(ctx: Ctx, code: string): Promise<Scanned> {
  const packed = await itemByBarcode(ctx, code)
  if (packed) return { menuItemId: packed.id, grams: null }
  const label = readWeightBarcode(code)
  const weighed = label ? await itemByBarcode(ctx, label.plu) : null
  if (label && weighed?.soldBy === 'weight') return { menuItemId: weighed.id, grams: label.grams }
  throw notFound('Item')
}
