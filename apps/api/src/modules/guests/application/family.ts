/**
 * The family card. Children's data is kept only with the parent's yes, as little of it as does the job, sealed, and
 * nothing is ever sent about a child or to one.
 */
import type { Allergen, Child, ChildInput } from '@mubinflow/contracts'
import { ChildInput as ChildSchema } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { ageOn, birthdayIn, GROWN_UP } from '../domain/family.ts'
import { consentHistory, currentConsent, recordConsent } from './consent.ts'
import { lockGuest, requireGuest } from './profiles.ts'

type Stored = z.output<typeof ChildSchema>

/** Reads sealed rows into what is shown. Grown-up ones are left out, even before the night's removal. */
export async function openChildren(
  ctx: Ctx,
  rows: readonly { id: string; sealed: string }[],
  withAllergies: boolean,
): Promise<Child[]> {
  if (rows.length === 0) return []
  const plain = await ctx.unseal(rows.map((r) => r.sealed))
  const today = localDate(ctx.now)
  return rows
    .map((row, i) => {
      const child = JSON.parse(plain[i] ?? '') as Stored
      return {
        id: row.id,
        name: child.name,
        age: ageOn(today, { ...child, birthDay: child.birthDay ?? null }),
        birthdayIn: birthdayIn(today, { ...child, birthDay: child.birthDay ?? null }),
        birthYear: child.birthYear,
        birthMonth: child.birthMonth,
        birthDay: child.birthDay ?? null,
        allergies: withAllergies ? (child.allergies as Allergen[]) : [],
      }
    })
    .filter((child) => child.age < GROWN_UP)
    .sort((a, b) => a.age - b.age || a.name.localeCompare(b.name))
}

export async function childrenOf(
  ctx: Ctx,
  guestIds: readonly string[],
  withAllergies: boolean,
): Promise<Map<string, Child[]>> {
  const map = new Map<string, Child[]>()
  if (guestIds.length === 0) return map
  const rows = await ctx.tx
    .selectFrom('guests.child')
    .select(['id', 'guestId', 'sealed'])
    .where('guestId', 'in', [...guestIds])
    .execute()
  for (const [guestId, own] of Map.groupBy(rows, (r) => r.guestId)) {
    map.set(guestId, await openChildren(ctx, own, withAllergies))
  }
  return map
}

export async function listChildren(ctx: Ctx, guestId: string): Promise<Child[]> {
  const guest = await requireGuest(ctx, guestId)
  return (await childrenOf(ctx, [guest.id], ctx.can('guests.health'))).get(guest.id) ?? []
}

export async function saveChild(
  ctx: Ctx,
  guestId: string,
  childId: string,
  input: ChildInput & { consent: boolean },
): Promise<void> {
  const guest = await requireGuest(ctx, guestId)
  await lockGuest(ctx, guest.id)
  if (!input.consent) {
    throw invalid('family_consent_needed', 'Information about a child is kept only if the parent agrees')
  }
  const { consent: _, ...fields } = input
  const child = ChildSchema.parse(fields)
  const age = ageOn(localDate(ctx.now), { ...child, birthDay: child.birthDay ?? null })
  if (age < 0 || age >= GROWN_UP) throw invalid('child_age', 'A family card is for children under 18')
  const existing = await ctx.tx
    .selectFrom('guests.child')
    .select('guestId')
    .where('id', '=', childId)
    .executeTakeFirst()
  if (existing && existing.guestId !== guest.id) throw notFound('Child')
  if (!currentConsent(await consentHistory(ctx, guest.id)).family) {
    await recordConsent(ctx, guest.id, {
      purpose: 'family',
      channel: null,
      granted: true,
      source: 'staff',
      language: guest.language as 'en' | 'ar',
    })
  }
  const sealed = await ctx.seal(JSON.stringify(child))
  await ctx.tx
    .insertInto('guests.child')
    .values({ id: childId, companyId: ctx.companyId, guestId: guest.id, sealed })
    .onConflict((c) => c.column('id').doUpdateSet({ sealed }))
    .execute()
  // No name and nothing about the child in the log.
  await ctx.audit('guests.family_changed', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id, branchId: null })
}

export async function removeChild(ctx: Ctx, guestId: string, childId: string): Promise<void> {
  const guest = await requireGuest(ctx, guestId)
  await lockGuest(ctx, guest.id)
  const gone = await ctx.tx
    .deleteFrom('guests.child')
    .where('id', '=', childId)
    .where('guestId', '=', guest.id)
    .returning('id')
    .executeTakeFirst()
  if (!gone) return
  await ctx.audit('guests.family_changed', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id, branchId: null })
}

export async function withdrawFamily(ctx: Ctx, guestId: string): Promise<void> {
  const guest = await requireGuest(ctx, guestId)
  await lockGuest(ctx, guest.id)
  await ctx.tx.deleteFrom('guests.child').where('guestId', '=', guest.id).execute()
  if (currentConsent(await consentHistory(ctx, guest.id)).family) {
    await recordConsent(ctx, guest.id, {
      purpose: 'family',
      channel: null,
      granted: false,
      source: 'staff',
      language: guest.language as 'en' | 'ar',
    })
  }
  await ctx.audit('guests.family_removed', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id, branchId: null })
}

/** Once a day: a child who turned 18 is nobody's business any more. */
export async function removeGrownUps(ctx: Ctx): Promise<number> {
  const rows = await ctx.tx.selectFrom('guests.child').select(['id', 'sealed']).execute()
  if (rows.length === 0) return 0
  const kept = new Set((await openChildren(ctx, rows, false)).map((c) => c.id))
  const grown = rows.filter((r) => !kept.has(r.id)).map((r) => r.id)
  if (grown.length) await ctx.tx.deleteFrom('guests.child').where('id', 'in', grown).execute()
  return grown.length
}
