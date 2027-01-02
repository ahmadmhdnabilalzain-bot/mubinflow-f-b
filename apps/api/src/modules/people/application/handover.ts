/**
 * The shift handover. Whoever ends a shift writes what broke, what ran out and who is unhappy; whoever starts reads it
 * and signs. Both are only added: what was wrong is put right by a new handover, never changed.
 */
import type { BodyOf, peopleApi, ShiftHandover } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { handoverParts } from '../domain/handover.ts'
import { PERSONAL } from '../domain/personal.ts'
import { today } from './attendance.ts'
import { myStaff } from './common.ts'

/** Shown to the staff: the last few, and older ones nobody has signed for as long as this. */
const SHOWN = 3
const UNSIGNED_DAYS = 7
const BOOK_DAYS = 30

const since = (ctx: Ctx, days: number) => new Date(ctx.now.getTime() - days * 86_400_000).toISOString()

async function read(ctx: Ctx, days: number): Promise<ShiftHandover[]> {
  const rows = await ctx.tx
    .selectFrom('people.handover')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('at', '>', since(ctx, days))
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .execute()
  if (rows.length === 0) return []
  const signed = await ctx.tx
    .selectFrom('people.handoverSignature')
    .select(['handoverId', 'userId', 'userName', 'at'])
    .where('branchId', '=', ctx.branch)
    .where(
      'handoverId',
      'in',
      rows.map((r) => r.id),
    )
    .orderBy('at')
    .execute()
  return rows.map((r) => {
    const signatures = signed.filter((s) => s.handoverId === r.id)
    return {
      id: r.id,
      day: r.day,
      at: r.at,
      fromName: r.fromName,
      mine: r.fromUserId === ctx.actor.id,
      broke: r.broke,
      ranOut: r.ranOut,
      unhappy: r.unhappy,
      other: r.other,
      signatures: signatures.map((s) => ({ name: s.userName, at: s.at })),
      signedByMe: signatures.some((s) => s.userId === ctx.actor.id),
    }
  })
}

export async function latest(ctx: Ctx): Promise<ShiftHandover[]> {
  const all = await read(ctx, UNSIGNED_DAYS)
  return all.filter((h, i) => i < SHOWN || h.signatures.length === 0)
}

export const book = (ctx: Ctx): Promise<ShiftHandover[]> => read(ctx, BOOK_DAYS)

export async function write(ctx: Ctx, input: BodyOf<typeof peopleApi.writeHandover>) {
  const parts = handoverParts(input)
  // A guest's number does not belong on a page that the whole team reads.
  if (Object.values(parts).some((text) => text && PERSONAL.test(text))) {
    throw invalid('handover_personal', 'Leave out telephone numbers and email addresses')
  }
  const me = await myStaff(ctx)
  const added = await ctx.tx
    .insertInto('people.handover')
    .values({
      id: input.id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      day: await today(ctx),
      fromUserId: ctx.actor.id as string,
      fromName: me?.name ?? ctx.actor.name,
      ...parts,
      at: ctx.now.toISOString(),
    })
    // Sent twice by a phone with a weak line, it is one handover.
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (added) {
    // Only that there is one: what is in it may name a guest's table, and a locked screen shows alerts.
    if (parts.broke || parts.unhappy) {
      await ctx.notify({
        kind: 'people.handover',
        permission: 'people.manage_tasks',
        link: '/team/handover',
      })
    }
    await ctx.live('people.handover')
  }
  return { ok: true as const }
}

export async function sign(ctx: Ctx, id: string) {
  const handover = await ctx.tx
    .selectFrom('people.handover')
    .select(['fromUserId'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!handover) throw notFound('Handover')
  if (handover.fromUserId === ctx.actor.id) {
    throw invalid('handover_own', 'The next shift signs it, not whoever wrote it')
  }
  const me = await myStaff(ctx)
  await ctx.tx
    .insertInto('people.handoverSignature')
    .values({
      id: sql<string>`platform.stable_id('people.handover_signature', ${id}::text, ${ctx.actor.id}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      handoverId: id,
      userId: ctx.actor.id as string,
      userName: me?.name ?? ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('people.handover')
  return { ok: true as const }
}
