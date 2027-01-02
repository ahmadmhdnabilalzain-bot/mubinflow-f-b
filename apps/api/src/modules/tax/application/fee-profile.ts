import type { Channel } from '@mubinflow/contracts'
import type { FeeProfile } from '@mubinflow/core'
import { businessDay } from '@mubinflow/core'
import { vatRateOn } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { entityAt, getBranch } from '../../identity/index.ts'

const EATING_IN: readonly Channel[] = ['waiter', 'table_qr']

/**
 * What this branch charges today on one channel. Orders keep the profile they were opened with,
 * so a change at midnight never alters a table that is already eating.
 */
export async function feeProfile(ctx: Ctx, input: { channel: Channel }): Promise<FeeProfile> {
  const branch = await getBranch(ctx, ctx.branch)
  const entity = await entityAt(ctx, branch.id)
  const today = businessDay(ctx.now, branch.closingHour)
  const row = await ctx.tx
    .selectFrom('tax.feeProfile')
    .selectAll()
    .where('branchId', '=', branch.id)
    .where('validFrom', '<=', today)
    .orderBy('validFrom', 'desc')
    .limit(1)
    .executeTakeFirst()
  const channels = row?.serviceChargeChannels.length ? row.serviceChargeChannels : EATING_IN
  return {
    // Only a registered business may charge VAT.
    vatBp: entity.trn ? vatRateOn(today) : 0,
    serviceChargeBp: row && channels.includes(input.channel) ? row.serviceChargeBp : 0,
    municipalityFeeBp: row && !relieved(row, today) ? row.municipalityFeeBp : 0,
    feeOnServiceCharge: row?.feeOnServiceCharge ?? false,
    vatOnFee: row?.vatOnFee ?? false,
    priceBasis: (row?.priceBasis ?? 'all_inclusive') as FeeProfile['priceBasis'],
  }
}

/** Inside the days for which the authority granted relief from the fee. */
function relieved(row: { reliefFrom: string | null; reliefTo: string | null }, day: string): boolean {
  return !!row.reliefFrom && day >= row.reliefFrom && (!row.reliefTo || day <= row.reliefTo)
}
