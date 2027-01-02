import type { Scanned } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { itemByBarcode } from '../../catalog/index.ts'
import { readPriceBarcode, readWeightBarcode } from '../domain/barcode.ts'
import { scaleLabels } from './scale-labels.ts'

/** A packed product's own barcode, or a label from the scale with the weight or the price in it. */
export async function scanned(ctx: Ctx, code: string): Promise<Scanned> {
  const packed = await itemByBarcode(ctx, code)
  if (packed) return { menuItemId: packed.id, grams: null, priceFils: null }
  const priced = readPriceBarcode(code, (await scaleLabels(ctx)).pricePrefixes)
  const label = priced ?? readWeightBarcode(code)
  const weighed = label ? await itemByBarcode(ctx, label.plu) : null
  if (!label || weighed?.soldBy !== 'weight') throw notFound('Item')
  return {
    menuItemId: weighed.id,
    grams: 'grams' in label ? label.grams : null,
    priceFils: 'priceFils' in label ? label.priceFils : null,
  }
}
