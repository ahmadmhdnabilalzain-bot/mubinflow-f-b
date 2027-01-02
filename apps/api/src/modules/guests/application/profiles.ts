import { randomBytes, randomInt } from 'node:crypto'
import type { GuestInput, MarketingChannel } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { nameKey, searchText } from '../domain/names.ts'
import { type Allergy, writeAllergies } from '../infrastructure/health.ts'
import { stableId } from '../infrastructure/stable.ts'
import { consentHistory, currentConsent, recordConsent } from './consent.ts'

/** The profile an id stands for today: a merged profile points on, an erased one is gone. */
export async function resolveGuest(ctx: Ctx, id: string) {
  let next = id
  for (let hop = 0; hop < 10; hop++) {
    const row = await ctx.tx.selectFrom('guests.guest').selectAll().where('id', '=', next).executeTakeFirst()
    if (!row || row.erasedAt) return null
    if (!row.mergedInto) return row
    next = row.mergedInto
  }
  return null
}

export async function requireGuest(ctx: Ctx, id: string) {
  const guest = await resolveGuest(ctx, id)
  if (!guest) throw notFound('Guest')
  return guest
}

/** Holds back everything else that changes this guest's totals or points until this transaction ends. */
export const lockGuest = (ctx: Ctx, guestId: string) => ctx.lock(`guests.guest:${guestId}`)

export async function phonesOf(ctx: Ctx, guestIds: string[]): Promise<Map<string, string[]>> {
  if (guestIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('guests.phone')
    .select(['guestId', 'number'])
    .where('guestId', 'in', guestIds)
    .orderBy('position')
    .execute()
  const map = new Map<string, string[]>()
  for (const row of rows) map.set(row.guestId, [...(map.get(row.guestId) ?? []), row.number])
  return map
}

export async function refreshSearch(ctx: Ctx, guestId: string): Promise<void> {
  const guest = await ctx.tx
    .selectFrom('guests.guest')
    .select(['name', 'regularNumber', 'email', 'companyName', 'tags', 'erasedAt', 'mergedInto'])
    .where('id', '=', guestId)
    .executeTakeFirstOrThrow()
  const gone = guest.erasedAt || guest.mergedInto
  const phones = (await phonesOf(ctx, [guestId])).get(guestId) ?? []
  const search = gone ? '' : searchText({ ...guest, phones })
  const key = gone ? '' : nameKey(guest.name)
  // Only when it differs: rewriting the same would travel to the other server for nothing.
  await ctx.tx
    .updateTable('guests.guest')
    .set({ search, nameKey: key })
    .where('id', '=', guestId)
    .where((eb) => eb.or([eb('search', '!=', search), eb('nameKey', '!=', key)]))
    .execute()
}

export function readPhones(typed: readonly string[]): string[] {
  const numbers = typed.map((raw) => {
    const number = normalisePhone(raw)
    if (!number) throw invalid('phone_invalid', `${raw} is not a phone number`, { phone: raw })
    return number
  })
  return [...new Set(numbers)]
}

/** One at a time per number, so two people adding the same guest make one profile. */
export async function lockPhones(ctx: Ctx, numbers: string[]): Promise<void> {
  for (const number of [...numbers].sort()) await ctx.lock(`guests.phone:${number}`)
}

export async function guestByPhone(ctx: Ctx, number: string): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('guests.phone')
    .select('guestId')
    .where('companyId', '=', ctx.companyId)
    .where('number', '=', number)
    .executeTakeFirst()
  return row?.guestId ?? null
}

async function setPhones(ctx: Ctx, guestId: string, numbers: string[]): Promise<void> {
  await lockPhones(ctx, numbers)
  for (const number of numbers) {
    const owner = await guestByPhone(ctx, number)
    if (owner && owner !== guestId) {
      throw conflict('phone_taken', `${number} belongs to another guest`, { phone: number })
    }
  }
  const have = await ctx.tx
    .selectFrom('guests.phone')
    .select(['id', 'number', 'position'])
    .where('guestId', '=', guestId)
    .execute()
  for (const old of have.filter((p) => !numbers.includes(p.number))) {
    await ctx.tx.deleteFrom('guests.phone').where('id', '=', old.id).execute()
  }
  for (const [position, number] of numbers.entries()) {
    if (have.some((p) => p.number === number && p.position === position)) continue
    // One row per number, with the same id on every server.
    await ctx.tx
      .insertInto('guests.phone')
      .values({
        id: stableId(ctx.companyId, number),
        companyId: ctx.companyId,
        guestId,
        number,
        position,
      })
      .onConflict((c) => c.columns(['companyId', 'number']).doUpdateSet({ guestId, position }))
      .execute()
  }
}

const columns = (input: GuestInput) => ({
  name: input.name,
  language: input.language,
  email: input.email?.toLowerCase() ?? null,
  birthMonth: input.birthday?.month ?? null,
  birthDay: input.birthday?.day ?? null,
  birthYear: input.birthday?.year ?? null,
  companyName: input.companyName || null,
  trn: input.trn || null,
  note: input.note || null,
  tags: input.tags,
  avoids: input.avoids,
})

/**
 * A number of four digits while there is room, then five and six. Random, so it does not show how many guests
 * there are or when someone joined. Two servers that are apart can still draw the same one: see arrivals.
 */
export async function freeNumber(ctx: Ctx): Promise<number> {
  for (let digits = 4; digits <= 8; digits++) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const regularNumber = randomInt(10 ** (digits - 1), 10 ** digits)
      await ctx.lock(`guests.number:${regularNumber}`)
      const taken = await ctx.tx
        .selectFrom('guests.guest')
        .select('id')
        .where('companyId', '=', ctx.companyId)
        .where('regularNumber', '=', regularNumber)
        .executeTakeFirst()
      if (!taken) return regularNumber
    }
  }
  throw new Error('No free regular number')
}

/**
 * A guest with a phone number gets an id made from it, so the same new person entered on two servers is one guest.
 * If that id already belongs to somebody, who has since changed their number, a fresh one.
 */
async function newGuestId(ctx: Ctx, phone: string | undefined): Promise<string> {
  if (phone) {
    const { rows } = await sql<{ id: string; taken: boolean }>`
      select s.id, exists (select 1 from guests.guest g where g.id = s.id) as taken
      from (select ${stableId(ctx.companyId, phone)} as id) s`.execute(ctx.tx)
    const [stable] = rows
    if (stable && !stable.taken) return stable.id
  }
  return ctx.newId()
}

export async function createGuest(
  ctx: Ctx,
  input: GuestInput,
  source: string,
  options: { audit?: boolean } = {},
): Promise<{ id: string; regularNumber: string }> {
  const numbers = readPhones(input.phones)
  await lockPhones(ctx, numbers)
  const id = await newGuestId(ctx, numbers[0])
  const regularNumber = await freeNumber(ctx)
  await ctx.tx
    .insertInto('guests.guest')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      regularNumber,
      source,
      unsubscribeToken: randomBytes(18).toString('base64url'),
      ...columns(input),
    })
    .execute()
  await setPhones(ctx, id, numbers)
  await refreshSearch(ctx, id)
  await ctx.emit('guests.created', { guestId: id })
  if (options.audit !== false) await ctx.audit('guests.created', { entity: 'guest', entityId: id })
  await ctx.live('guests', { id })
  return { id, regularNumber: String(regularNumber) }
}

export async function updateGuest(ctx: Ctx, id: string, input: GuestInput): Promise<void> {
  const guest = await requireGuest(ctx, id)
  await lockGuest(ctx, guest.id)
  await ctx.tx.updateTable('guests.guest').set(columns(input)).where('id', '=', guest.id).execute()
  await setPhones(ctx, guest.id, readPhones(input.phones))
  await refreshSearch(ctx, guest.id)
  await ctx.audit('guests.updated', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id })
}

/**
 * The profile with this phone number, or a new one. For reservations, ordering, the sign-up page and anyone else
 * who has a name and a number. An existing profile is never changed. Callers check permissions.
 */
export async function findOrCreateGuest(
  ctx: Ctx,
  guest: { name: string; phone: string; language: 'en' | 'ar'; source: string },
): Promise<{ id: string }> {
  const [number] = readPhones([guest.phone]) as [string]
  await lockPhones(ctx, [number])
  const existing = await guestByPhone(ctx, number)
  if (existing) return { id: (await resolveGuest(ctx, existing))?.id ?? existing }
  const { id } = await createGuest(
    ctx,
    {
      name: guest.name.trim().slice(0, 120) || number,
      phones: [number],
      language: guest.language,
      tags: [],
      avoids: [],
    },
    guest.source,
  )
  return { id }
}

export async function setAllergies(
  ctx: Ctx,
  id: string,
  input: {
    allergies: { allergen: Allergy['allergen']; note?: string | null | undefined }[]
    consent: boolean
    /** Who was asked: staff at a desk, or the guest in their own account. */
    source?: 'staff' | 'account'
  },
): Promise<void> {
  const guest = await requireGuest(ctx, id)
  await lockGuest(ctx, guest.id)
  if (input.allergies.length > 0 && !input.consent) {
    throw invalid('allergy_consent_needed', 'Allergies are health information: the guest has to agree first')
  }
  const had = currentConsent(await consentHistory(ctx, guest.id)).allergy
  if (had !== input.consent) {
    await recordConsent(ctx, guest.id, {
      purpose: 'allergy',
      channel: null,
      granted: input.consent,
      source: input.source ?? 'staff',
      language: guest.language as 'en' | 'ar',
    })
  }
  const unique = new Map(input.allergies.map((a) => [a.allergen, a.note || null]))
  await writeAllergies(
    ctx,
    guest.id,
    input.consent ? [...unique].map(([allergen, note]) => ({ allergen, note })) : [],
  )
  // Which allergies is health data and stays out of the log.
  await ctx.audit('guests.allergies_changed', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id })
}

export async function setMarketing(ctx: Ctx, id: string, channels: MarketingChannel[]): Promise<void> {
  const guest = await requireGuest(ctx, id)
  await lockGuest(ctx, guest.id)
  const now = currentConsent(await consentHistory(ctx, guest.id)).marketing
  const changed = [
    ...channels.filter((c) => !now.includes(c)).map((channel) => ({ channel, granted: true })),
    ...now.filter((c) => !channels.includes(c)).map((channel) => ({ channel, granted: false })),
  ]
  for (const change of changed) {
    await recordConsent(ctx, guest.id, {
      purpose: 'marketing',
      ...change,
      source: 'staff',
      language: guest.language as 'en' | 'ar',
    })
  }
  if (changed.length) {
    await ctx.audit('guests.marketing_changed', {
      entity: 'guest',
      entityId: guest.id,
      details: { channels },
    })
    await ctx.live('guests', { id: guest.id })
  }
}

export async function setStatus(
  ctx: Ctx,
  id: string,
  input: { vip: boolean; blockedReason: string | null },
): Promise<void> {
  const guest = await requireGuest(ctx, id)
  await ctx.tx.updateTable('guests.guest').set(input).where('id', '=', guest.id).execute()
  await ctx.audit(input.blockedReason ? 'guests.blocked' : 'guests.status_changed', {
    entity: 'guest',
    entityId: guest.id,
    details: { vip: input.vip, reason: input.blockedReason },
  })
  await ctx.live('guests', { id: guest.id })
}
