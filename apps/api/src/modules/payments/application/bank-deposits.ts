import type { BankDeposit } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'

export async function bankDeposits(ctx: Ctx, from: string, to: string): Promise<BankDeposit[]> {
  const rows = await ctx.tx
    .selectFrom('payments.cashMovement as m')
    .leftJoin('payments.depositSlip as s', 's.movementId', 'm.id')
    .select([
      'm.id',
      'm.businessDay',
      'm.at',
      'm.amountFils',
      'm.reason',
      'm.staffName',
      's.reference',
      's.slipFileId',
      's.confirmedBy',
      's.confirmedAt',
    ])
    .where('m.branchId', '=', ctx.branch)
    .where('m.kind', '=', 'bank_deposit')
    .where('m.businessDay', '>=', from)
    .where('m.businessDay', '<=', to)
    .orderBy('m.at', 'desc')
    .limit(1_000)
    .execute()
  return rows.map((r) => ({
    id: r.id,
    businessDay: r.businessDay,
    at: r.at,
    // Money leaving the drawer is written as a minus.
    amountFils: Math.abs(r.amountFils),
    note: r.reason,
    takenBy: r.staffName,
    slip:
      r.reference && r.confirmedAt
        ? {
            reference: r.reference,
            fileId: r.slipFileId,
            confirmedBy: r.confirmedBy ?? '',
            confirmedAt: r.confirmedAt,
          }
        : null,
  }))
}

export async function confirmDeposit(
  ctx: Ctx,
  id: string,
  input: { reference: string; slipFileId?: string | null | undefined },
) {
  await ctx.lock(`payments.deposit_slip:${id}`)
  const movement = await ctx.tx
    .selectFrom('payments.cashMovement')
    .select('amountFils')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'bank_deposit')
    .executeTakeFirst()
  if (!movement) throw notFound('Deposit')
  // The slip shows an account number, so only those who see the money may open it.
  if (input.slipFileId) await protectFile(ctx, input.slipFileId, 'payments.view')
  const added = await ctx.tx
    .insertInto('payments.depositSlip')
    .values({
      id: sql<string>`platform.stable_id('payments.deposit_slip', ${ctx.companyId}::text, ${id}::text)`,
      companyId: ctx.companyId,
      movementId: id,
      reference: input.reference,
      slipFileId: input.slipFileId ?? null,
      confirmedBy: ctx.actor.name,
      confirmedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!added) throw conflict('deposit_confirmed', 'This deposit is already confirmed')
  await ctx.audit('payments.deposit_confirmed', {
    entity: 'cash_movement',
    entityId: id,
    details: { reference: input.reference, amountFils: Math.abs(movement.amountFils) },
  })
  await ctx.live('payments')
  return { ok: true as const }
}
