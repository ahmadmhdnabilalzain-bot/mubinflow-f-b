import type { Tx } from '../../../platform/db.ts'
import { joinWindows, type Window } from '../domain/notice.ts'

/** Announced work between two moments. Work called an emergency was not planned, and counts as down time. */
export async function plannedWork(tx: Tx, from: Date, to: Date): Promise<Window[]> {
  const rows = await tx
    .selectFrom('operator.notice')
    .select(['startsAt', 'endsAt'])
    .where('kind', '=', 'maintenance')
    .where('emergency', '=', false)
    .where('endsAt', '>', from.toISOString())
    .where('startsAt', '<', to.toISOString())
    .execute()
  return joinWindows(
    rows.map((r) => ({
      from: new Date(Math.max(new Date(r.startsAt).getTime(), from.getTime())),
      to: new Date(Math.min(new Date(r.endsAt as string).getTime(), to.getTime())),
    })),
  )
}

export async function uptimeTarget(tx: Tx): Promise<number | null> {
  const row = await tx.selectFrom('operator.business').select('uptimeTargetPercent').executeTakeFirst()
  return row?.uptimeTargetPercent == null ? null : Number(row.uptimeTargetPercent)
}
