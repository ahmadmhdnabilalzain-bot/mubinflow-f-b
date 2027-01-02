/**
 * "Something is wrong" (E74): what the signals already noted, set out as facts with a way to look, for the people who
 * have the right. Nothing here says anybody did anything wrong, and the person's own side can be written beside it.
 */
import type { Exception, ExceptionKind } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { guestContact } from '../../guests/index.ts'
import { tradingDay } from './signals.ts'

/** The same person discounting the same guest this often in the window is shown. */
const REPEATS = 3

type Fact = Omit<Exception, 'sides'>

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

async function facts(ctx: Ctx, from: string, to: string): Promise<Fact[]> {
  const days = { from, to }
  const base = (kind: ExceptionKind) => ({ kind, guestName: null, count: 1, reason: null, ...days })
  const voids = await ctx.tx
    .selectFrom('insights.void')
    .select(['id', 'at', 'name', 'valueFils', 'reason', 'byName'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .where('afterBill', '=', true)
    .execute()
  const drawers = await ctx.tx
    .selectFrom('insights.drawerOpen')
    .select(['id', 'at', 'reason', 'byName'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .execute()
  const refunds = await ctx.tx
    .selectFrom('insights.sale')
    .select(['id', 'issuedAt as at', 'number', 'totalFils', 'reason', 'byName'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .where('doc', '=', 'credit_note')
    .where('guestId', 'is', null)
    .where('replacesInvoiceId', 'is', null)
    .execute()
  const repeats = await sql<{ guest: string; by: string; count: number; value: string; at: string }>`
    select s.guest_id as guest, d.by_name as by, count(distinct s.id)::int as count,
      sum(s.discount_fils) as value, max(s.issued_at) as at
    from insights.sale s
    join insights.discount d on d.order_id = s.order_id and not d.removed
    where s.company_id = ${ctx.companyId} and s.branch_id = ${ctx.branch} and s.doc = 'invoice'
      and s.business_day between ${from} and ${to} and s.guest_id is not null and s.discount_fils <> 0
    group by s.guest_id, d.by_name
    having count(distinct s.id) >= ${REPEATS}`.execute(ctx.tx)

  const found: Fact[] = [
    ...voids.map((v) => ({
      ...base('void_after_bill'),
      ref: v.id,
      at: v.at,
      byName: v.byName,
      subject: v.name,
      valueFils: v.valueFils,
      reason: v.reason,
    })),
    ...drawers.map((d) => ({
      ...base('drawer_no_sale'),
      ref: d.id,
      at: d.at,
      byName: d.byName,
      subject: null,
      valueFils: null,
      reason: d.reason,
    })),
    ...refunds.map((r) => ({
      ...base('refund_no_guest'),
      ref: r.id,
      at: r.at,
      byName: r.byName,
      subject: r.number,
      valueFils: Math.abs(Number(r.totalFils)),
      reason: r.reason,
    })),
  ]
  // A guest's name is shown only to somebody who may see guests anyway.
  const named = ctx.can('guests.view')
  for (const r of repeats.rows) {
    found.push({
      ...base('repeat_discount'),
      ref: `${r.guest}:${r.by}`,
      at: new Date(r.at).toISOString(),
      byName: r.by,
      subject: null,
      guestName: named ? ((await guestContact(ctx, { id: r.guest }))?.name ?? null) : null,
      valueFils: Number(r.value),
      count: r.count,
    })
  }
  return found.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

const windowOf = async (ctx: Ctx, days: number) => {
  const to = await tradingDay(ctx, ctx.branch)
  return { from: addDays(to, -(days - 1)), to }
}

export async function exceptions(ctx: Ctx, days: number): Promise<Exception[]> {
  const { from, to } = await windowOf(ctx, days)
  const found = await facts(ctx, from, to)
  const sides = await ctx.tx
    .selectFrom('insights.side')
    .select(['about', 'ref', 'said', 'writtenBy', 'at'])
    .where('branchId', '=', ctx.branch)
    .orderBy('at')
    .execute()
  return found.map((fact) => ({
    ...fact,
    sides: sides
      .filter((s) => s.about === fact.kind && s.ref === fact.ref)
      .map(({ said, writtenBy, at }) => ({ said, writtenBy, at })),
  }))
}

export async function addSide(ctx: Ctx, about: ExceptionKind, ref: string, said: string): Promise<void> {
  // Only beside a fact that is there to be seen.
  const { from, to } = await windowOf(ctx, 90)
  if (!(await facts(ctx, from, to)).some((f) => f.kind === about && f.ref === ref)) throw notFound('Fact')
  await ctx.tx
    .insertInto('insights.side')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      about,
      ref,
      said,
      writtenBy: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('insights.side_added', { entity: 'exception', details: { about } })
  await ctx.live('insights', { branchId: ctx.branch })
}
