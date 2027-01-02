import { randomInt } from 'node:crypto'
import type { CompInput, CompLeft } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { alcoholicItems, singleDrinksHere } from '../../catalog/index.ts'
import { addDiscount, orderView } from '../../ordering/index.ts'
import { ownDiscountFils } from './follow.ts'
import { readSettings, tradingDay } from './shared.ts'

const ofPerson = async (ctx: Ctx, day: string, userId: string | null) =>
  ctx.tx
    .selectFrom('nightlife.comp')
    .select(['kind', 'valueFils'])
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', day)
    .where('userId', userId === null ? 'is' : '=', userId)
    .execute()

/** Money given away in one person's name: their comps, and the drinks their tokens were used for. */
const givenFils = (rows: Awaited<ReturnType<typeof ofPerson>>) =>
  rows.reduce((sum, r) => sum + Number(r.valueFils ?? 0), 0)

export async function compLeft(ctx: Ctx): Promise<CompLeft> {
  const settings = await readSettings(ctx)
  const rows = await ofPerson(ctx, await tradingDay(ctx), ctx.actor.id)
  return {
    limitFils: settings.compLimitFils,
    usedFils: givenFils(rows),
    tokenLimit: settings.tokenLimit,
    tokensUsed: rows.filter((r) => r.kind === 'token').length,
  }
}

/** Holds one person's limit while it is checked and used. */
const lockLimit = (ctx: Ctx, day: string, userId: string | null = ctx.actor.id) =>
  ctx.lock(`nightlife.comp:${userId}:${day}`)

async function lineOn(ctx: Ctx, orderId: string, lineId: string) {
  const view = await orderView(ctx, orderId)
  const line = view.lines.find((l) => l.id === lineId && (l.state === 'sent' || l.state === 'draft'))
  if (!line) throw notFound('Item')
  // What is given away is the dish less any discount on it. Entry credit on the bill does not lower that: it goes
  // back to the wristband when it is no longer needed.
  const valueFils = line.grossFils - ownDiscountFils(view, lineId)
  if (valueFils === 0) throw conflict('already_free', 'This is already free')
  return { ...line, valueFils }
}

const free = (ctx: Ctx, orderId: string, lineId: string, reason: string) =>
  addDiscount(ctx, orderId, { lineId, kind: 'free', value: 0, reason }, { paidFor: true })

export async function giveComp(ctx: Ctx, input: z.output<typeof CompInput>): Promise<void> {
  const day = await tradingDay(ctx)
  await lockLimit(ctx, day)
  const line = await lineOn(ctx, input.orderId, input.lineId)
  const left = await compLeft(ctx)
  if (left.usedFils + line.valueFils > left.limitFils) {
    throw conflict('comp_limit', 'This is more than what you may give away tonight', {
      leftFils: Math.max(0, left.limitFils - left.usedFils),
    })
  }
  await free(ctx, input.orderId, input.lineId, `Comp: ${input.note}`)
  await ctx.tx
    .insertInto('nightlife.comp')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDate: day,
      kind: 'comp',
      orderId: input.orderId,
      lineId: input.lineId,
      valueFils: line.valueFils,
      userId: ctx.actor.id,
      userName: ctx.actor.name,
      note: input.note,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('nightlife.comp_given', {
    entity: 'order',
    entityId: input.orderId,
    details: { name: line.name, amountFils: line.valueFils, reason: input.note },
  })
  await ctx.live('nightlife')
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const code = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')

export async function issueTokens(ctx: Ctx, input: { count: number; forName?: string | null | undefined }) {
  const day = await tradingDay(ctx)
  await lockLimit(ctx, day)
  const left = await compLeft(ctx)
  if (left.tokensUsed + input.count > left.tokenLimit) {
    throw conflict('token_limit', 'This is more tokens than you may give out tonight', {
      left: Math.max(0, left.tokenLimit - left.tokensUsed),
    })
  }
  const codes = Array.from({ length: input.count }, code)
  await ctx.tx
    .insertInto('nightlife.comp')
    .values(
      codes.map((tokenCode) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        businessDate: day,
        kind: 'token',
        userId: ctx.actor.id,
        userName: ctx.actor.name,
        tokenCode,
        note: input.forName || null,
        at: ctx.now.toISOString(),
      })),
    )
    .execute()
  await ctx.audit('nightlife.tokens_issued', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { count: input.count, name: input.forName ?? null },
  })
  await ctx.live('nightlife')
  return { codes }
}

/** A token is good for one drink on the night it was made. */
export async function redeemToken(ctx: Ctx, input: { orderId: string; lineId: string; code: string }) {
  const token = await ctx.tx
    .selectFrom('nightlife.comp')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'token')
    .where('businessDate', '=', await tradingDay(ctx))
    .where('tokenCode', '=', input.code.toUpperCase())
    .forUpdate()
    .executeTakeFirst()
  if (!token) throw notFound('Token')
  if (token.redeemedAt) throw conflict('token_used', 'This token was already used')
  const line = await lineOn(ctx, input.orderId, input.lineId)
  if (line.type !== 'drink' && line.type !== 'alcohol') {
    throw conflict('token_for_drinks', 'Drink tokens are for drinks')
  }
  if (line.menuItemId && (await singleDrinksHere(ctx))) {
    if ((await alcoholicItems(ctx, [line.menuItemId])).size > 0) {
      throw invalid('alcohol_offer', 'Free drinks and several drinks for one price are not allowed here')
    }
  }
  // One token, one drink: not a bottle, a package or a round, which a manager's money limit may not cover.
  if (line.qty !== 1000) throw conflict('token_one_drink', 'A drink token covers one drink')
  const { tokenMaxFils, packageItemIds } = await readSettings(ctx)
  if (line.valueFils > tokenMaxFils || (line.menuItemId && packageItemIds.includes(line.menuItemId))) {
    throw conflict('token_too_dear', 'This costs more than a drink token covers')
  }
  // A token spends its maker's limit, as a comp of theirs would.
  const day = await tradingDay(ctx)
  await lockLimit(ctx, day, token.userId)
  const { compLimitFils } = await readSettings(ctx)
  const leftFils = compLimitFils - givenFils(await ofPerson(ctx, day, token.userId))
  if (line.valueFils > leftFils) {
    throw conflict('comp_limit', 'This is more than what you may give away tonight', {
      leftFils: Math.max(0, leftFils),
    })
  }
  await free(ctx, input.orderId, input.lineId, `Drink token ${token.tokenCode}`)
  await ctx.tx
    .updateTable('nightlife.comp')
    .set({
      orderId: input.orderId,
      lineId: input.lineId,
      valueFils: line.valueFils,
      redeemedAt: ctx.now.toISOString(),
    })
    .where('id', '=', token.id)
    .execute()
  await ctx.audit('nightlife.token_used', {
    entity: 'order',
    entityId: input.orderId,
    details: { name: line.name, amountFils: line.valueFils },
  })
  await ctx.live('nightlife')
}
