import type { MergePreview } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid } from '../../../platform/errors.ts'
import { openLots } from '../domain/loyalty.ts'
import { readAllergies, writeAllergies } from '../infrastructure/health.ts'
import { consentHistory, currentConsent, recordConsent } from './consent.ts'
import { listChildren } from './family.ts'
import { remember } from './forgotten.ts'
import { recalculate } from './habits.ts'
import { addEntry, balances, entriesOf, loyaltyHistory, POINTS } from './loyalty.ts'
import { lockGuest, phonesOf, refreshSearch, requireGuest } from './profiles.ts'
import { listPromises } from './promises.ts'
import { getProfile, liveGuests, summaryColumns, toSummaries } from './queries.ts'
import { listValue } from './value.ts'

/** Everything kept about one person, to hand to them. */
export async function exportPerson(ctx: Ctx, id: string): Promise<Record<string, unknown>> {
  const guest = await requireGuest(ctx, id)
  const profile = await getProfile(ctx, guest.id)
  const allergies = (await readAllergies(ctx, [guest.id])).get(guest.id) ?? []
  const where = (table: 'guests.feedback' | 'guests.campaignMessage' | 'guests.slip' | 'guests.redemption') =>
    ctx.tx.selectFrom(table).selectAll().where('guestId', '=', guest.id).execute()
  const strip = (rows: Record<string, unknown>[]) =>
    rows.map(({ id: _id, companyId: _c, rowNode: _n, rowVersion: _v, ...rest }) => rest)
  const data = {
    exportedAt: ctx.now.toISOString(),
    profile: { ...profile, allergies },
    visits: strip(
      await ctx.tx
        .selectFrom('guests.invoiceFact')
        .select(['businessDay', 'issuedAt', 'channel', 'totalFils', 'lines'])
        .where('guestId', '=', guest.id)
        .orderBy('issuedAt')
        .execute(),
    ),
    loyalty: await loyaltyHistory(ctx, guest.id),
    giftCardsAndCredit: await listValue(ctx, guest.id),
    feedback: strip(await where('guests.feedback')),
    messages: strip(await where('guests.campaignMessage')),
    followUps: strip(await where('guests.slip')),
    rewardsUsed: strip(await where('guests.redemption')),
    children: await listChildren(ctx, guest.id),
    promises: await listPromises(ctx, { show: 'open', guestId: guest.id }),
    promisesClosed: await listPromises(ctx, { show: 'closed', guestId: guest.id }),
  }
  await ctx.audit('guests.data_exported', { entity: 'guest', entityId: guest.id })
  return data
}

/** Takes the person's name out of alerts already sent. */
export async function scrubAlerts(ctx: Ctx, guestId: string): Promise<void> {
  await ctx.tx
    .updateTable('platform.notification')
    .set({ params: json({ name: '—' }) })
    .where((eb) =>
      eb.or([
        eb('dedupeKey', 'like', `guests:slip:${guestId}:%`),
        eb('dedupeKey', 'like', `guests:feedback:${guestId}:%`),
      ]),
    )
    .execute()
}

/**
 * Forgets a person: name, numbers, allergies, notes, habits and messages. Invoices are legal documents and stay;
 * records that are only ever added to (consent, points) stay without anything that says who it was.
 */
export async function eraseGuest(ctx: Ctx, id: string): Promise<void> {
  const guest = await requireGuest(ctx, id)
  await lockGuest(ctx, guest.id)
  // Points are forfeited, which also takes them off what is owed.
  for (const { card, balance, valueFils } of await balances(ctx, guest.id)) {
    if (balance === 0 && valueFils === 0) continue
    await addEntry(ctx, {
      guestId: guest.id,
      card,
      kind: 'expire',
      amount: -balance,
      valueFils: -valueFils,
      sourceKey: `erase:${guest.id}:${card}`,
    })
  }
  // Earlier profiles merged into this one are the same person.
  const merged = await ctx.tx
    .selectFrom('guests.guest')
    .select('id')
    .where('mergedInto', '=', guest.id)
    .execute()
  const ids = [guest.id, ...merged.map((m) => m.id)]
  // Read before they go: bookings that name only a number are found by these.
  const numbers = await ctx.tx
    .selectFrom('guests.phone')
    .select('number')
    .where('guestId', 'in', ids)
    .execute()
  const phoneHashes = await Promise.all(numbers.map((p) => ctx.keyedHash(`guests.erased_phone:${p.number}`)))
  const remove = (
    table:
      | 'guests.phone'
      | 'guests.health'
      | 'guests.habit'
      | 'guests.slip'
      | 'guests.invoiceFact'
      | 'guests.campaignMessage'
      | 'guests.appSubscription'
      | 'guests.callAttempt'
      | 'guests.promise'
      | 'guests.child',
  ) => ctx.tx.deleteFrom(table).where('guestId', 'in', ids).execute()
  for (const table of [
    'guests.phone',
    'guests.health',
    'guests.habit',
    'guests.slip',
    'guests.invoiceFact',
    'guests.campaignMessage',
    'guests.appSubscription',
    'guests.callAttempt',
    'guests.promise',
    'guests.child',
  ] as const) {
    await remove(table)
  }
  await ctx.tx.deleteFrom('guests.presence').where('guestId', 'in', ids).execute()
  await ctx.tx.deleteFrom('guests.expected').where('guestId', 'in', ids).execute()
  await ctx.tx
    .updateTable('guests.feedback')
    .set({ guestId: null, comment: null, answerComment: null, questionHash: null, askOk: false })
    .where('guestId', 'in', ids)
    .execute()
  await ctx.tx.updateTable('guests.valueAccount').set({ guestId: null }).where('guestId', 'in', ids).execute()
  await ctx.tx
    .updateTable('guests.guest')
    .set({
      name: '',
      email: null,
      birthMonth: null,
      birthDay: null,
      birthYear: null,
      companyName: null,
      trn: null,
      note: null,
      tags: [],
      avoids: [],
      vip: false,
      blockedReason: null,
      search: '',
      nameKey: '',
      erasedAt: ctx.now.toISOString(),
    })
    .where('id', 'in', ids)
    .execute()
  for (const guestId of ids) {
    await scrubAlerts(ctx, guestId)
    await remember(ctx, guestId, 'erased', null)
  }
  await ctx.emit('guests.erased', { guestId: guest.id, phoneHashes })
  await ctx.audit('guests.erased', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id, branchId: null })
}

/** Same name in either script, or the same email. */
export async function findDuplicates(ctx: Ctx) {
  const groups = async (column: 'g.nameKey' | 'g.email') =>
    liveGuests(ctx)
      .select(sql<string[]>`array_agg(g.id order by g.created_at)`.as('ids'))
      .where(column, 'is not', null)
      .where(column, '<>', '')
      .groupBy(column)
      .having(sql`count(*)`, '>', 1)
      .having(sql`count(*)`, '<=', 5)
      .limit(50)
      .execute()
  const found = [
    ...(await groups('g.email')).map((g) => ({ reason: 'email' as const, ids: g.ids })),
    ...(await groups('g.nameKey')).map((g) => ({ reason: 'name' as const, ids: g.ids })),
  ]
  const seen = new Set<string>()
  const unique = found.filter((g) => {
    const key = [...g.ids].sort().join()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const ids = unique.flatMap((g) => g.ids)
  if (ids.length === 0) return []
  const rows = await summaryColumns(liveGuests(ctx).where('g.id', 'in', ids)).execute()
  const byId = new Map((await toSummaries(ctx, rows)).map((s) => [s.id, s]))
  return unique.map((g) => ({
    reason: g.reason,
    guests: g.ids.flatMap((id) => byId.get(id) ?? []),
  }))
}

async function pair(ctx: Ctx, input: { fromId: string; intoId: string }) {
  const from = await requireGuest(ctx, input.fromId)
  const into = await requireGuest(ctx, input.intoId)
  if (from.id === into.id) throw invalid('same_guest', 'These are already one profile')
  return { from, into }
}

export async function mergePreview(
  ctx: Ctx,
  input: { fromId: string; intoId: string },
): Promise<MergePreview> {
  const { from, into } = await pair(ctx, input)
  const rows = await summaryColumns(liveGuests(ctx).where('g.id', 'in', [from.id, into.id])).execute()
  const summaries = await toSummaries(ctx, rows)
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const totals = await ctx.tx
    .selectFrom('guests.habit')
    .select([
      sql<number>`coalesce(sum(visits), 0)::int`.as('visits'),
      sql<number>`coalesce(sum(total_fils), 0)::bigint`.as('totalFils'),
    ])
    .where('guestId', 'in', [from.id, into.id])
    .executeTakeFirstOrThrow()
  const points = await ctx.tx
    .selectFrom('guests.loyaltyBalance')
    .select(sql<number>`coalesce(sum(balance), 0)::int`.as('points'))
    .where('guestId', 'in', [from.id, into.id])
    .where('cardId', '=', POINTS)
    .executeTakeFirstOrThrow()
  const allergies = await readAllergies(ctx, [from.id, into.id])
  const phones = await phonesOf(ctx, [from.id, into.id])
  const fromSummary = byId.get(from.id)
  const intoSummary = byId.get(into.id)
  if (!fromSummary || !intoSummary) throw invalid('same_guest', 'Choose two profiles')
  return {
    from: fromSummary,
    into: intoSummary,
    visits: totals.visits,
    totalFils: totals.totalFils,
    points: points.points,
    phones: [...(phones.get(into.id) ?? []), ...(phones.get(from.id) ?? [])],
    allergies: new Set([...allergies.values()].flat().map((a) => a.allergen)).size,
  }
}

/** Moves everything from one profile into another. Nothing is lost; the safer answer wins where they differ. */
export async function mergeGuests(ctx: Ctx, input: { fromId: string; intoId: string }): Promise<void> {
  const { from, into } = await pair(ctx, input)
  for (const id of [from.id, into.id].sort()) await lockGuest(ctx, id)

  const phones = await phonesOf(ctx, [from.id, into.id])
  const offset = phones.get(into.id)?.length ?? 0
  await ctx.tx
    .updateTable('guests.phone')
    .set({ guestId: into.id, position: sql`position + ${offset}` })
    .where('guestId', '=', from.id)
    .execute()

  // Every allergy either profile warned about.
  const health = await readAllergies(ctx, [from.id, into.id])
  const allergies = new Map(
    [...(health.get(from.id) ?? []), ...(health.get(into.id) ?? [])].map((a) => [a.allergen, a]),
  )
  const theirs = currentConsent(await consentHistory(ctx, from.id))
  const ours = currentConsent(await consentHistory(ctx, into.id))
  const language = into.language as 'en' | 'ar'
  const source = 'merge'
  if (allergies.size) {
    await writeAllergies(ctx, into.id, [...allergies.values()])
    if (!ours.allergy) {
      await recordConsent(ctx, into.id, {
        purpose: 'allergy',
        channel: null,
        granted: true,
        source,
        language,
      })
    }
  }
  await writeAllergies(ctx, from.id, [])
  // A channel stays on only if neither profile said no to it.
  for (const channel of ['whatsapp', 'sms', 'email', 'call'] as const) {
    const said = [ours, theirs].filter((p) => p.answered(channel))
    const granted = said.length > 0 && said.every((p) => p.marketing.includes(channel))
    if (granted !== ours.marketing.includes(channel)) {
      await recordConsent(ctx, into.id, { purpose: 'marketing', channel, granted, source, language })
    }
  }

  // Points move as new entries that keep their expiry dates.
  for (const { card, balance, valueFils } of await balances(ctx, from.id)) {
    if (balance === 0 && valueFils === 0) continue
    const lots =
      balance > 0
        ? openLots(await entriesOf(ctx, from.id, card))
        : [{ amount: balance, valueFils, expiresOn: null }]
    await addEntry(ctx, {
      guestId: from.id,
      card,
      kind: 'merge',
      amount: -balance,
      valueFils: -valueFils,
      sourceKey: `merge-out:${from.id}:${card}`,
    })
    for (const [i, lot] of lots.entries()) {
      await addEntry(ctx, {
        guestId: into.id,
        card,
        kind: 'merge',
        amount: lot.amount,
        valueFils: lot.valueFils,
        expiresOn: lot.expiresOn,
        sourceKey: `merge-in:${from.id}:${card}:${i}`,
      })
    }
  }

  await ctx.tx
    .updateTable('guests.invoiceFact')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.redemption')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.valueAccount')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.feedback')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.presence')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.expected')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.appSubscription')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx.updateTable('guests.child').set({ guestId: into.id }).where('guestId', '=', from.id).execute()
  // The parent's yes goes with the children.
  if (theirs.family && !ours.family) {
    await recordConsent(ctx, into.id, { purpose: 'family', channel: null, granted: true, source, language })
  }
  await ctx.tx
    .updateTable('guests.promise')
    .set({ guestId: into.id })
    .where('guestId', '=', from.id)
    .execute()
  await ctx.tx.deleteFrom('guests.slip').where('guestId', '=', from.id).execute()
  await ctx.tx.deleteFrom('guests.habit').where('guestId', '=', from.id).execute()
  await ctx.tx
    .deleteFrom('guests.campaignMessage')
    .where('guestId', '=', from.id)
    .where('status', '=', 'pending')
    .execute()

  await ctx.tx
    .updateTable('guests.guest')
    .set({ mergedInto: into.id, search: '', nameKey: '' })
    .where('id', '=', from.id)
    .execute()
  await ctx.tx
    .updateTable('guests.guest')
    .set({
      email: into.email ?? from.email,
      birthMonth: into.birthMonth ?? from.birthMonth,
      birthDay: into.birthDay ?? from.birthDay,
      birthYear: into.birthYear ?? from.birthYear,
      companyName: into.companyName ?? from.companyName,
      trn: into.trn ?? from.trn,
      note: [into.note, from.note].filter(Boolean).join('\n').slice(0, 1000) || null,
      tags: [...new Set([...into.tags, ...from.tags])].slice(0, 20),
      avoids: [...new Set([...into.avoids, ...from.avoids])].slice(0, 30),
      vip: into.vip || from.vip,
      blockedReason: into.blockedReason ?? from.blockedReason,
    })
    .where('id', '=', into.id)
    .execute()
  await refreshSearch(ctx, into.id)
  await recalculate(ctx, into.id)
  await remember(ctx, from.id, 'merged', into.id)
  await ctx.emit('guests.merged', { fromId: from.id, intoId: into.id })
  await ctx.audit('guests.merged', { entity: 'guest', entityId: into.id, details: { fromId: from.id } })
  await ctx.live('guests', { branchId: null })
}
