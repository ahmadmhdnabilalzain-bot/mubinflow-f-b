import type { Emirate } from '@mubinflow/contracts'
import { PLASTIC_ITEMS } from '@mubinflow/contracts'
import { plasticBan } from '@mubinflow/uae-rules'

interface Goods {
  id: string
  name: string
  plasticItem: string | null
  recycled: boolean
  thicknessMicrons: number | null
}

/**
 * The goods that may not be supplied here. A bag whose thickness nobody wrote down is warned about, not stopped:
 * only a ban that is known to apply blocks. Recycled items made in the UAE are exempt.
 */
export function bannedGoods<G extends Goods>(goods: readonly G[], emirate: Emirate, day: string): G[] {
  return goods.filter((g) => {
    const item = PLASTIC_ITEMS.find((p) => p === g.plasticItem)
    const rule = item && !g.recycled ? plasticBan(item, emirate, day, g.thicknessMicrons) : undefined
    return !!rule && (rule.underMicrons === undefined || g.thicknessMicrons !== null)
  })
}
