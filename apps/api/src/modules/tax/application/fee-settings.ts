import type { Channel, FeeSettings, FeeSettingsInput, FeeSettingsRow } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { feeFor, serviceChargeNeedsWarning, vatRateOn } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { entityAt, getBranch } from '../../identity/index.ts'

export async function feeSettings(ctx: Ctx): Promise<FeeSettings> {
  const branch = await getBranch(ctx)
  const entity = await entityAt(ctx, branch.id)
  const today = businessDay(ctx.now, branch.closingHour)
  const rows = await ctx.tx
    .selectFrom('tax.feeProfile')
    .selectAll()
    .where('branchId', '=', branch.id)
    .orderBy('validFrom', 'desc')
    .execute()
  const history: FeeSettingsRow[] = rows.map((r) => ({
    validFrom: r.validFrom,
    serviceChargeBp: r.serviceChargeBp,
    serviceChargeChannels: r.serviceChargeChannels as Channel[],
    municipalityFeeBp: r.municipalityFeeBp,
    feeOnServiceCharge: r.feeOnServiceCharge,
    vatOnFee: r.vatOnFee,
    priceBasis: r.priceBasis,
    note: r.note,
    reliefFrom: r.reliefFrom,
    reliefTo: r.reliefTo,
    freeFoodAllowanceBp: r.freeFoodAllowanceBp,
  }))
  const rule = feeFor(branch, today)
  return {
    today,
    vatRegistered: !!entity.trn,
    vatBp: entity.trn ? vatRateOn(today) : 0,
    history,
    current: history.find((r) => r.validFrom <= today) ?? null,
    suggestion: rule
      ? {
          key: rule.key,
          rateBp: rule.noDefault ? null : rule.rateBp,
          confidence: rule.confidence,
          source: rule.source,
          authority: rule.authority,
        }
      : null,
    serviceChargeWarning: serviceChargeNeedsWarning(branch),
  }
}

export async function saveFeeSettings(ctx: Ctx, input: FeeSettingsInput): Promise<FeeSettings> {
  const branch = await getBranch(ctx)
  if (input.validFrom < businessDay(ctx.now, branch.closingHour)) {
    // Past days were already billed with the old charges.
    throw invalid('past_date', 'Charges can only change from today on')
  }
  if (input.municipalityFeeBp > 0 && (input.feeOnServiceCharge === null || input.vatOnFee === null)) {
    throw invalid('fee_questions', 'Answer both questions about the fee')
  }
  if (input.serviceChargeBp > 0 && serviceChargeNeedsWarning(branch) && !input.acceptServiceChargeWarning) {
    throw invalid('service_charge_warning', 'Confirm the warning about service charges first')
  }
  if (input.reliefTo && (!input.reliefFrom || input.reliefTo < input.reliefFrom)) {
    throw invalid('bad_period', 'The relief ends before it starts')
  }
  const values = {
    reliefFrom: input.reliefFrom ?? null,
    reliefTo: input.reliefTo ?? null,
    freeFoodAllowanceBp: input.freeFoodAllowanceBp ?? null,
    serviceChargeBp: input.serviceChargeBp,
    serviceChargeChannels: input.serviceChargeChannels,
    municipalityFeeBp: input.municipalityFeeBp,
    feeOnServiceCharge: input.feeOnServiceCharge ?? false,
    vatOnFee: input.vatOnFee ?? false,
    priceBasis: input.priceBasis,
    note: input.note ?? null,
  }
  // The fixed id would clash, not merge, if two people saved the same day at once.
  await ctx.lock('tax.fee_profile')
  await ctx.tx
    .insertInto('tax.feeProfile')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'tax.fee_profile', ${branch.id}::text, ${input.validFrom}::text)`,
      companyId: ctx.companyId,
      branchId: branch.id,
      validFrom: input.validFrom,
      ...values,
    })
    .onConflict((c) => c.columns(['branchId', 'validFrom']).doUpdateSet(values))
    .execute()
  await ctx.audit('tax.fees_changed', {
    entity: 'branch',
    entityId: branch.id,
    details: {
      validFrom: input.validFrom,
      ...values,
      acceptedWarning: input.acceptServiceChargeWarning,
    },
  })
  await ctx.live('tax')
  return feeSettings(ctx)
}
