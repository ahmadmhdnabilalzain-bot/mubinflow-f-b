import type { EventPayload, Intercompany, IntercompanyState, LegalEntity } from '@mubinflow/contracts'
import { applyRate } from '@mubinflow/core'
import { vatRateOn } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { entityAt, getBranch, listLegalEntities } from '../../identity/index.ts'
import { reserveSeries } from './number-series.ts'
import { taxGroup } from './scope.ts'

const KEY = 'tax.intercompany'
const Answer = z.enum(['unasked', 'charge', 'accountant'])

export const intercompanyAnswer = (ctx: Ctx) => ctx.setting(KEY, Answer, 'unasked')

export async function saveIntercompanyAnswer(ctx: Ctx, answer: 'charge' | 'accountant') {
  await ctx.saveSetting(KEY, answer, null)
  await ctx.audit('tax.intercompany_answered', { details: { answer } })
  await ctx.live('tax', { branchId: null })
  return intercompanyState(ctx)
}

const party = (entity: LegalEntity) => ({
  name: entity.name,
  nameAr: entity.nameAr,
  trn: entity.trn,
  address: entity.address,
  addressAr: entity.addressAr,
})

/**
 * Notes stock that changes owner between two of the companies, as it happens and at what it cost. Whether VAT is charged
 * on it is asked of the business; the record is there either way, so that the answer also covers what was sent before.
 */
export async function noteTransfer(ctx: Ctx, event: EventPayload<'stock.value_changed'>): Promise<void> {
  if (!ctx.branchId || (event.kind !== 'transfer_out' && event.kind !== 'transfer_in')) return
  if (event.kind === 'transfer_out') {
    if (!event.otherBranchId) return
    const from = await entityAt(ctx, ctx.branch, event.businessDay)
    const to = await entityAt(ctx, event.otherBranchId, event.businessDay)
    if (from.id === to.id) return
    await write(ctx, event.sourceId, false, event.businessDay, from, to, -event.valueFils)
    return
  }
  // Goods that come back to the branch that sent them take the charge back with them.
  const sent = await ctx.tx
    .selectFrom('tax.intercompany')
    .selectAll()
    .where('transferId', '=', event.sourceId)
    .where('branchId', '=', ctx.branch)
    .where('returned', '=', false)
    .executeTakeFirst()
  if (!sent) return
  const entities = await listLegalEntities(ctx)
  const find = (id: string) => entities.find((e) => e.id === id) ?? (entities[0] as LegalEntity)
  await write(
    ctx,
    event.sourceId,
    true,
    event.businessDay,
    find(sent.fromEntityId),
    find(sent.toEntityId),
    -Math.min(event.valueFils, sent.netFils),
  )
}

async function write(
  ctx: Ctx,
  transferId: string,
  returned: boolean,
  date: string,
  from: LegalEntity,
  to: LegalEntity,
  netFils: number,
) {
  const exists = await ctx.tx
    .selectFrom('tax.intercompany')
    .select('id')
    .where('transferId', '=', transferId)
    .where('returned', '=', returned)
    .executeTakeFirst()
  if (exists) return
  const prefix = await reserveSeries(ctx, ctx.branch)
  const number = String(await ctx.nextNumber('tax.intercompany')).padStart(6, '0')
  const branch = await getBranch(ctx, ctx.branch)
  await ctx.tx
    .insertInto('tax.intercompany')
    .values({
      id: sql<string>`platform.stable_id('tax.intercompany', ${transferId}::text, ${String(returned)})`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      transferId,
      returned,
      number: `${prefix}-IC-${number}`,
      date,
      fromEntityId: from.id,
      toEntityId: to.id,
      netFils,
      vatFils: from.trn ? applyRate(netFils, vatRateOn(date)) : 0,
      seller: json({ ...party(from), emirate: branch.emirate }),
      buyer: json(party(to)),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('tax', { branchId: null })
}

type Row = Awaited<ReturnType<typeof rows>>[number]
const rows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('tax.intercompany')
    .selectAll()
    .orderBy('date', 'desc')
    .orderBy('number', 'desc')
    .execute()

const toDocument = (r: Row, disregarded: boolean): Intercompany => ({
  id: r.id,
  number: r.number,
  date: r.date,
  returned: r.returned,
  fromEntityId: r.fromEntityId,
  toEntityId: r.toEntityId,
  netFils: r.netFils,
  vatFils: disregarded ? 0 : r.vatFils,
  disregarded,
  seller: r.seller as Intercompany['seller'],
  buyer: r.buyer as Intercompany['buyer'],
})

const inOneGroup = async (ctx: Ctx) => {
  const group = await taxGroup(ctx)
  return (a: string, b: string) =>
    group.answer === 'group' && group.members.includes(a) && group.members.includes(b)
}

export async function intercompanyState(ctx: Ctx): Promise<IntercompanyState> {
  const within = await inOneGroup(ctx)
  return {
    answer: await intercompanyAnswer(ctx),
    documents: (await rows(ctx)).map((r) => toDocument(r, within(r.fromEntityId, r.toEntityId))),
  }
}

export async function intercompanyDocument(ctx: Ctx, id: string): Promise<Intercompany> {
  const found = (await intercompanyState(ctx)).documents.find((d) => d.id === id)
  if (!found) throw notFound('Invoice')
  return found
}
