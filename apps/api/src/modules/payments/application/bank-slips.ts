import type { BankDeposit } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'

/** After this long without a slip somebody should go and look. */
const LATE_DAYS = 2

const daysSince = (iso: string, now: Date) => Math.floor((now.getTime() - Date.parse(iso)) / 86_400_000)

const movements = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('payments.cashMovement as m')
    .leftJoin('payments.bankDepositSlip as s', (join) =>
      join.onRef('s.movementId', '=', 'm.id').onRef('s.branchId', '=', 'm.branchId'),
    )
    .select([
      'm.id',
      'm.at',
      'm.amountFils',
      'm.reason',
      'm.staffName',
      'm.businessDay',
      's.slipNumber',
      's.bankedFils',
      's.fileId',
      's.confirmedByName',
      's.confirmedAt',
    ])
    .where('m.branchId', '=', ctx.branch)
    .where('m.kind', '=', 'bank_deposit')

export async function bankDeposits(ctx: Ctx, query: { from: string; to: string }): Promise<BankDeposit[]> {
  const rows = await movements(ctx)
    .where('m.businessDay', '>=', query.from)
    .where('m.businessDay', '<=', query.to)
    .orderBy('m.at', 'desc')
    .execute()
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    // It left the drawer, so it is kept negative there.
    amountFils: -r.amountFils,
    takenBy: r.staffName,
    note: r.reason,
    daysWaiting: r.confirmedAt ? 0 : daysSince(r.at, ctx.now),
    confirmation:
      r.confirmedAt === null
        ? null
        : {
            slipNumber: r.slipNumber ?? '',
            bankedFils: r.bankedFils ?? 0,
            fileId: r.fileId,
            by: r.confirmedByName ?? '',
            at: r.confirmedAt,
          },
  }))
}

export async function confirmBankDeposit(
  ctx: Ctx,
  movementId: string,
  input: { slipNumber: string; bankedFils: number; fileId: string | null },
): Promise<void> {
  await ctx.lock(`payments.bank_slip:${movementId}`)
  const movement = await movements(ctx).where('m.id', '=', movementId).executeTakeFirst()
  if (!movement) throw notFound('Bank deposit')
  if (movement.confirmedAt) throw conflict('deposit_confirmed', 'The slip of this deposit is in already')
  if (input.fileId) await protectFile(ctx, input.fileId, 'payments.shifts')
  await ctx.tx
    .insertInto('payments.bankDepositSlip')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      movementId,
      slipNumber: input.slipNumber,
      bankedFils: input.bankedFils,
      fileId: input.fileId,
      confirmedBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      confirmedByName: ctx.actor.name,
      confirmedAt: ctx.now.toISOString(),
    })
    .execute()
  const difference = input.bankedFils + movement.amountFils
  await ctx.audit('payments.deposit_confirmed', {
    entity: 'cashMovement',
    entityId: movementId,
    details: { slip: input.slipNumber, bankedFils: input.bankedFils, differenceFils: difference },
  })
  if (difference !== 0) {
    await ctx.notify({
      kind: 'payments.deposit_differs',
      severity: 'warning',
      permission: 'payments.shifts',
      params: { amountFils: Math.abs(difference), slip: input.slipNumber },
      link: '/money/bank-deposits',
      dedupeKey: `payments.deposit_differs:${movementId}`,
    })
  }
  await ctx.live('payments')
}

/** Once a day per branch: tells the managers about each deposit that still has no slip. */
export async function remindDeposits(ctx: Ctx): Promise<void> {
  const rows = await movements(ctx)
    .where('s.confirmedAt', 'is', null)
    .where('m.at', '<', new Date(ctx.now.getTime() - LATE_DAYS * 86_400_000).toISOString())
    .execute()
  for (const row of rows) {
    await ctx.notify({
      kind: 'payments.deposit_unconfirmed',
      severity: 'warning',
      permission: 'payments.shifts',
      params: { amountFils: -row.amountFils, days: daysSince(row.at, ctx.now) },
      link: '/money/bank-deposits',
      dedupeKey: `payments.deposit_unconfirmed:${row.id}`,
    })
  }
}
