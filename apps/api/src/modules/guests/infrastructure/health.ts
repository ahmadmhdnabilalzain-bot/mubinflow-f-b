import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { stableId } from './stable.ts'

export interface Allergy {
  allergen: Allergen
  note: string | null
}

/** What is inside one sealed row. An allergy taken off stays as "removed", so the news reaches the other server. */
type Stored = Allergy & { removed: boolean }

async function stored(ctx: Ctx, guestIds: string[]): Promise<(Stored & { guestId: string })[]> {
  if (guestIds.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('guests.health')
    .select(['guestId', 'sealed'])
    .where('guestId', 'in', guestIds)
    .execute()
  const plain = await ctx.unseal(rows.map((r) => r.sealed))
  return rows.map((row, i) => ({ ...(JSON.parse(plain[i] ?? '') as Stored), guestId: row.guestId }))
}

/** Allergies are health data: they are encrypted before they reach the database. */
export async function readAllergies(ctx: Ctx, guestIds: string[]): Promise<Map<string, Allergy[]>> {
  const map = new Map<string, Allergy[]>()
  const rows = (await stored(ctx, guestIds)).sort((a, b) => a.allergen.localeCompare(b.allergen))
  for (const { guestId, allergen, note, removed } of rows) {
    if (!removed) map.set(guestId, [...(map.get(guestId) ?? []), { allergen, note }])
  }
  return map
}

async function put(ctx: Ctx, guestId: string, row: Stored): Promise<void> {
  // A fingerprint with the company's key: an id made from the allergen's name could be guessed back.
  const pair = await ctx.keyedHash(`guests.allergy:${guestId}:${row.allergen}`)
  const sealed = await ctx.seal(JSON.stringify(row))
  await ctx.tx
    .insertInto('guests.health')
    .values({ id: stableId(guestId, pair), companyId: ctx.companyId, guestId, sealed })
    .onConflict((c) => c.column('id').doUpdateSet({ sealed }))
    .execute()
}

/** Makes this the list of one guest. Rows that do not change are left alone, so they cannot undo the other server. */
export async function writeAllergies(ctx: Ctx, guestId: string, allergies: Allergy[]): Promise<void> {
  const before = new Map((await stored(ctx, [guestId])).map((r) => [r.allergen, r]))
  for (const { allergen, note } of allergies) {
    const had = before.get(allergen)
    if (!had || had.removed || had.note !== note) await put(ctx, guestId, { allergen, note, removed: false })
  }
  const kept = new Set(allergies.map((a) => a.allergen))
  for (const had of before.values()) {
    if (!had.removed && !kept.has(had.allergen)) {
      await put(ctx, guestId, { allergen: had.allergen, note: null, removed: true })
    }
  }
}

/** Adds warnings without taking any away. */
export async function addAllergies(ctx: Ctx, guestId: string, allergies: Allergy[]): Promise<void> {
  const have = (await readAllergies(ctx, [guestId])).get(guestId) ?? []
  const names = new Set(have.map((a) => a.allergen))
  for (const { allergen, note } of allergies) {
    if (!names.has(allergen)) await put(ctx, guestId, { allergen, note, removed: false })
  }
}
