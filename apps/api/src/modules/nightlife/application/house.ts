import type { Ctx } from '../../../platform/context.ts'
import { ensureHouseItems } from '../../catalog/index.ts'

/** The dishes whose price is given at the moment: made when first needed, then found again. */
export async function houseItems(ctx: Ctx) {
  const ids = await ensureHouseItems(
    ctx,
    { name: 'Door and table charges', nameAr: 'رسوم الباب والطاولات' },
    [
      { sku: 'night-entry', name: 'Entry', nameAr: 'رسم الدخول' },
      { sku: 'night-shortfall', name: 'Minimum spend top-up', nameAr: 'استكمال الحد الأدنى' },
      { sku: 'night-kept-deposit', name: 'Deposit kept', nameAr: 'تأمين محتجز' },
    ],
  )
  return {
    entry: ids['night-entry'] ?? null,
    shortfall: ids['night-shortfall'] ?? null,
    keptDeposit: ids['night-kept-deposit'] as string,
  }
}
