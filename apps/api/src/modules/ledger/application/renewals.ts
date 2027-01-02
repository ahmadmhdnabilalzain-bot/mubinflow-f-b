/** Renewals falling in the weeks of the cash forecast: licences and permits, and the staff's papers and flights. */
import type { RenewalRow } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { licenceRenewals } from '../../compliance/index.ts'
import { staffRenewals } from '../../people/index.ts'
import { WEEKS } from '../domain/forecast.ts'

export async function renewalRows(ctx: Ctx, today: string): Promise<RenewalRow[]> {
  const until = addDays(today, WEEKS * 7 - 1)
  const licences: RenewalRow[] = (await licenceRenewals(ctx, until)).map((l) => ({
    source: 'licence',
    itemId: l.itemId,
    title: l.title,
    holderName: l.holderName,
    staffKind: null,
    count: 1,
    date: l.expiresOn,
    costFils: l.costFils,
  }))
  const staff: RenewalRow[] = (await staffRenewals(ctx, until)).map((s) => ({
    source: 'staff',
    itemId: null,
    title: null,
    holderName: '',
    staffKind: s.kind,
    count: s.count,
    date: s.date,
    costFils: s.amountFils,
  }))
  return [...licences, ...staff].sort((a, b) => a.date.localeCompare(b.date))
}
