import type {
  BreachInput,
  PrivacyRecords,
  PrivacySettings,
  ProcessingActivityInput,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { cutoff, PRIVACY_SETTINGS, privacySettings } from '../../../platform/privacy.ts'
import { eraseGuest } from './privacy.ts'

export async function privacyRecords(ctx: Ctx): Promise<PrivacyRecords> {
  const activities = await ctx.tx
    .selectFrom('guests.processingActivity')
    .select(['id', 'name', 'purpose', 'dataKept', 'keptFor', 'sharedWith'])
    .where('removedAt', 'is', null)
    .orderBy('name')
    .execute()
  const breaches = await ctx.tx
    .selectFrom('guests.breach')
    .select([
      'id',
      'foundOn',
      'what',
      'dataAffected',
      'peopleAffected',
      'actions',
      'authorityToldOn',
      'peopleToldOn',
    ])
    .orderBy('foundOn', 'desc')
    .execute()
  return { settings: await privacySettings(ctx), activities, breaches }
}

export async function savePrivacySettings(ctx: Ctx, input: PrivacySettings): Promise<void> {
  await ctx.saveSetting(PRIVACY_SETTINGS, input, null)
  await ctx.audit('privacy.settings_saved', {
    details: { guestMonths: input.guestMonths, bookingMonths: input.bookingMonths },
  })
}

export async function saveActivity(
  ctx: Ctx,
  id: string,
  input: z.output<typeof ProcessingActivityInput>,
): Promise<void> {
  const values = { ...input, removedAt: null }
  await ctx.tx
    .insertInto('guests.processingActivity')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('privacy.activity_saved', {
    entity: 'activity',
    entityId: id,
    details: { name: input.name },
  })
}

export async function removeActivity(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .updateTable('guests.processingActivity')
    .set({ removedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Entry')
  await ctx.audit('privacy.activity_removed', {
    entity: 'activity',
    entityId: id,
    details: { name: row.name },
  })
}

/** A breach is never removed: what changes is what was done and who has been told. */
export async function saveBreach(ctx: Ctx, id: string, input: z.output<typeof BreachInput>): Promise<void> {
  const today = localDate(ctx.now)
  if ([input.foundOn, input.authorityToldOn, input.peopleToldOn].some((day) => day && day > today)) {
    throw invalid('date_ahead', 'This date has not come yet')
  }
  await ctx.tx
    .insertInto('guests.breach')
    .values({ id, companyId: ctx.companyId, ...input })
    .onConflict((c) => c.column('id').doUpdateSet(input))
    .execute()
  await ctx.audit('privacy.breach_saved', {
    entity: 'breach',
    entityId: id,
    details: { foundOn: input.foundOn },
  })
}

/** At most this many a night, so that a first run on years of guests does not hold the database. */
const AT_ONCE = 200

/** Forgets guests not heard of for longer than the owner keeps them. Does nothing until a period is set. */
export async function forgetStaleGuests(ctx: Ctx): Promise<number> {
  const { guestMonths } = await privacySettings(ctx)
  if (!guestMonths) return 0
  const before = cutoff(ctx.now, guestMonths)
  const stale = await ctx.tx
    .selectFrom('guests.guest as g')
    .select('g.id')
    .where('g.mergedInto', 'is', null)
    .where('g.erasedAt', 'is', null)
    .where('g.createdAt', '<', before.toISOString())
    .where((eb) =>
      eb.not(
        eb.or([
          eb.exists(
            eb
              .selectFrom('guests.habit as h')
              .select('h.id')
              .whereRef('h.guestId', '=', 'g.id')
              .where('h.lastVisit', '>=', localDate(before)),
          ),
          eb.exists(
            eb
              .selectFrom('guests.consent as c')
              .select('c.id')
              .whereRef('c.guestId', '=', 'g.id')
              .where('c.at', '>=', before.toISOString()),
          ),
          eb.exists(eb.selectFrom('guests.expected as x').select('x.id').whereRef('x.guestId', '=', 'g.id')),
          // Money the company holds for them: they are still owed.
          eb.exists(
            eb.selectFrom('guests.valueAccount as v').select('v.id').whereRef('v.guestId', '=', 'g.id'),
          ),
        ]),
      ),
    )
    .limit(AT_ONCE)
    .execute()
  for (const { id } of stale) await eraseGuest(ctx, id)
  if (stale.length) await ctx.audit('privacy.guests_forgotten', { details: { count: stale.length } })
  return stale.length
}
