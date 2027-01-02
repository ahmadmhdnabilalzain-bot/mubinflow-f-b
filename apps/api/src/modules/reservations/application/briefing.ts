/**
 * Who is coming today, for the team to read before service: each party with its table, and what is worth knowing
 * about the guest, from allergies to the last time they left unhappy.
 */
import type { TeamBriefing } from '@mubinflow/contracts'
import { localTime } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listTables } from '../../floor/index.ts'
import { guestForOrder, lastComplaints } from '../../guests/index.ts'
import { today } from './floor.ts'

type Party = TeamBriefing['parties'][number]

export async function briefing(ctx: Ctx): Promise<TeamBriefing> {
  const day = await today(ctx)
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select([
      'id',
      'startsAt',
      'name',
      'partySize',
      'tableIds',
      'guestId',
      'notes',
      'occasion',
      'allergies',
      'status',
    ])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .where('status', 'in', ['booked', 'arrived', 'seated'])
    .orderBy('startsAt')
    .orderBy('name')
    .execute()
  const tables = new Map((await listTables(ctx)).map((t) => [t.id, t.name]))
  const guests = new Map<string, Awaited<ReturnType<typeof guestForOrder>>>()
  for (const id of new Set(rows.flatMap((r) => r.guestId ?? []))) guests.set(id, await guestForOrder(ctx, id))
  const complaints = await lastComplaints(
    ctx,
    [...guests.values()].flatMap((g) => g?.id ?? []),
  )
  return {
    day,
    parties: rows.map((r) => {
      const guest = r.guestId ? (guests.get(r.guestId) ?? null) : null
      return {
        id: r.id,
        time: localTime(new Date(r.startsAt)),
        name: r.name,
        partySize: r.partySize,
        status: r.status as Party['status'],
        tables: r.tableIds.flatMap((id) => tables.get(id) ?? []),
        occasion: r.occasion,
        notes: r.notes,
        // What was said for this booking and what the profile holds, together.
        allergies: [
          ...new Set([
            ...(r.allergies as Party['allergies']),
            ...(guest?.allergies ?? []).map((a) => a.allergen),
          ]),
        ],
        allergyNotes: (guest?.allergies ?? []).flatMap((a) => a.note ?? []),
        avoids: guest?.avoids ?? [],
        vip: guest?.vip ?? false,
        visits: guest?.visits ?? 0,
        tags: guest?.tags ?? [],
        guestNote: guest?.note ?? null,
        blocked: guest?.blocked ?? false,
        complaint: guest ? (complaints.get(guest.id) ?? null) : null,
      }
    }),
  }
}
