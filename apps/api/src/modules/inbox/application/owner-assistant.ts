/**
 * The assistant a person who works here asks on WhatsApp. The number is linked from their own signed-in account, and
 * everything it reads or changes is done as them, with their rights and the company's account as it is. A change
 * waits for "yes". Nothing of it is kept with the guests' conversations, where colleagues would read the figures.
 */
import { randomInt } from 'node:crypto'
import { catalogApi, insightsApi, type MyAssistant } from '@mubinflow/contracts'
import { fillMessage } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { AppError, forbidden } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { actorOfUser } from '../../../platform/session.ts'
import { getBranch } from '../../identity/index.ts'
import { languageOf } from '../domain/chat.ts'
import { FIGURES, OWNER } from '../domain/owner-texts.ts'
import { dishesNamed, type OwnerAsk, readOwner } from '../domain/owner-words.ts'

const MINUTE = 60_000

// Loaded when a message asks for them: both reach back to this module, and a plain import would go round in a circle.
const menu = () => import('../../catalog/index.ts')
const reports = () => import('../../insights/index.ts')

/** Only the person themselves, signed in with their password: not a till PIN, a card or our support. */
function ownSession(ctx: Ctx): string {
  if (ctx.actor.kind !== 'user' || ctx.actor.deviceId || !ctx.actor.id) throw forbidden('inbox.assistant')
  return ctx.actor.id
}

const mine = (ctx: Ctx, userId: string) =>
  ctx.tx.selectFrom('inbox.ownerPhone').selectAll().where('userId', '=', userId).executeTakeFirst()

export async function myAssistant(ctx: Ctx): Promise<MyAssistant> {
  const row = await mine(ctx, ownSession(ctx))
  const connected = await ctx.tx
    .selectFrom('inbox.account')
    .select('id')
    .where('channel', '=', 'whatsapp')
    .limit(1)
    .executeTakeFirst()
  return { phone: row?.phone ?? null, pairedAt: row?.pairedAt ?? null, available: connected !== undefined }
}

/** A code to send from the person's own WhatsApp to the venue's number. */
export async function newLinkCode(ctx: Ctx): Promise<{ code: string }> {
  const userId = ownSession(ctx)
  const code = String(randomInt(0, 100_000_000)).padStart(8, '0')
  const values = {
    codeHash: await ctx.keyedHash(code),
    codeExpiresAt: new Date(ctx.now.getTime() + 10 * MINUTE).toISOString(),
    epoch: Number(ctx.actor.data.epoch ?? 0),
  }
  await ctx.tx
    .insertInto('inbox.ownerPhone')
    .values({ id: ctx.newId(), companyId: ctx.companyId, userId, ...values })
    .onConflict((c) => c.columns(['companyId', 'userId']).doUpdateSet(values))
    .execute()
  return { code }
}

export async function unlinkMine(ctx: Ctx): Promise<void> {
  await ctx.tx.deleteFrom('inbox.ownerPhone').where('userId', '=', ownSession(ctx)).execute()
  await ctx.audit('inbox.assistant_unlinked', {})
}

// ---------------------------------------------------------------- messages

export interface OwnerTurn {
  phone: string
  userId: string
  epoch: number
  asked: OwnerAsk
  language: 'en' | 'ar'
}

/** Whether a message is from somebody who works here. Null: an ordinary guest, to be taken in as always. */
export async function ownerTurn(
  ctx: Ctx,
  message: { id: string; from: string; text: string },
): Promise<OwnerTurn | 'seen' | null> {
  const asked = readOwner(message.text)
  let row = await ctx.tx
    .selectFrom('inbox.ownerPhone')
    .selectAll()
    .where('phone', '=', message.from)
    .executeTakeFirst()
  if (asked.kind === 'link') {
    const waiting = await ctx.tx
      .selectFrom('inbox.ownerPhone')
      .selectAll()
      .where('codeHash', '=', await ctx.keyedHash(asked.code))
      .where('codeExpiresAt', '>', ctx.now.toISOString())
      .forUpdate()
      .executeTakeFirst()
    if (waiting) {
      // One number, one person.
      await ctx.tx
        .updateTable('inbox.ownerPhone')
        .set({ phone: null, pairedAt: null })
        .where('phone', '=', message.from)
        .execute()
      await ctx.tx
        .updateTable('inbox.ownerPhone')
        .set({ phone: message.from, pairedAt: ctx.now.toISOString(), codeHash: null, codeExpiresAt: null })
        .where('id', '=', waiting.id)
        .execute()
      row = { ...waiting, phone: message.from }
    }
  }
  if (!row) return null
  const seen = await ctx.tx
    .insertInto('inbox.ownerMessage')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'inbox.owner', ${message.id}::text)`,
      companyId: ctx.companyId,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!seen) return 'seen'
  return {
    phone: message.from,
    userId: row.userId,
    epoch: row.epoch,
    asked,
    language: languageOf(message.text),
  }
}

const money = (fils: number) => `AED ${(fils / 100).toFixed(2)}`

interface Waiting {
  itemId: string
  dish: string
  value: number
  oldFils: number
  newFils: number
}

const change = (itemId: string, value: number) => ({
  all: false,
  sectionIds: [],
  itemTypes: [],
  itemIds: [itemId],
  kind: 'amount' as const,
  value,
  roundToFils: 1 as const,
})

const mayPrice = (ctx: Ctx) => {
  if (!ctx.actor.everywhere.has('catalog.manage_prices')) throw forbidden('catalog.manage_prices')
}

async function setPending(ctx: Ctx, userId: string, waiting: Waiting | null) {
  await ctx.tx
    .updateTable('inbox.ownerPhone')
    .set({
      pending: waiting ? json(waiting) : null,
      pendingExpiresAt: waiting ? new Date(ctx.now.getTime() + 10 * MINUTE).toISOString() : null,
    })
    .where('userId', '=', userId)
    .execute()
}

async function figures(ctx: Ctx, question: string, language: 'en' | 'ar'): Promise<string> {
  const t = OWNER[language]
  const answer = await (await reports()).ask(ctx, question)
  if (!answer.report) return t.unclear
  const value = (kind: string, n: number) => (kind === 'money' ? money(n) : String(n))
  const lines = answer.figures.flatMap((f) => {
    const name = FIGURES[f.key]?.[language]
    return name ? [`${name}: ${value(f.kind, f.value)}`] : []
  })
  const top = answer.top.map((row, i) => {
    const name = (language === 'ar' ? row.nameAr : null) ?? row.name ?? row.code ?? ''
    return `${i + 1}. ${name} · ${value(answer.topColumn?.kind ?? '', row.value)}`
  })
  const body = [...lines, ...top]
  return [
    fillMessage(t.period, { from: answer.from, to: answer.to }),
    ...(body.length ? body : [t.none]),
  ].join('\n')
}

/** The answer to one message. Runs as the person who wrote it. */
export async function answerOwner(ctx: Ctx, turn: OwnerTurn): Promise<string> {
  const t = OWNER[turn.language]
  const { asked, userId } = turn
  if (asked.kind === 'link') return fillMessage(t.linked, { name: ctx.actor.name })
  if (asked.kind === 'unlink') {
    await ctx.tx.deleteFrom('inbox.ownerPhone').where('userId', '=', userId).execute()
    await ctx.audit('inbox.assistant_unlinked', {})
    return t.unlinked
  }
  if (asked.kind === 'help') return t.help
  if (asked.kind === 'yes' || asked.kind === 'no') {
    const row = await ctx.tx
      .selectFrom('inbox.ownerPhone')
      .select(['pending', 'pendingExpiresAt'])
      .where('userId', '=', userId)
      .forUpdate()
      .executeTakeFirst()
    const waiting =
      row?.pending && row.pendingExpiresAt && Date.parse(row.pendingExpiresAt) > ctx.now.getTime()
        ? (row.pending as unknown as Waiting)
        : null
    if (!waiting) return t.nothing
    await setPending(ctx, userId, null)
    if (asked.kind === 'no') return t.dropped
    // The rights and the account as they are now, not as they were when it was asked.
    mayPrice(ctx)
    const { applyPrices, previewPrices } = await menu()
    const now = await previewPrices(ctx, change(waiting.itemId, waiting.value))
    if (now[0]?.oldFils !== waiting.oldFils) return t.moved
    await applyPrices(ctx, change(waiting.itemId, waiting.value), [waiting])
    return fillMessage(t.changed, { dish: waiting.dish, new: money(waiting.newFils) })
  }
  await setPending(ctx, userId, null)
  if (asked.kind === 'question') return figures(ctx, asked.text, turn.language)
  mayPrice(ctx)
  const { itemIndex, previewPrices } = await menu()
  const dishes = (await itemIndex(ctx)).filter((d) => d.status === 'active')
  const named = dishesNamed(asked.dish, dishes)
  const [dish] = named
  if (!dish) return fillMessage(t.unknown_dish, { dish: asked.dish })
  if (named.length > 1) return fillMessage(t.many_dishes, { dish: asked.dish })
  const name = (turn.language === 'ar' ? dish.nameAr : null) ?? dish.name
  const value =
    asked.mode === 'set' ? asked.fils - dish.priceFils : asked.mode === 'up' ? asked.fils : -asked.fils
  const [row] = await previewPrices(ctx, change(dish.id, value))
  if (!row) return fillMessage(t.same, { dish: name, old: money(dish.priceFils) })
  await setPending(ctx, userId, {
    itemId: dish.id,
    dish: name,
    value,
    oldFils: row.oldFils,
    newFils: row.newFils,
  })
  return fillMessage(t.confirm, { dish: name, old: money(row.oldFils), new: money(row.newFils) })
}

/**
 * The company's plan and the state of its account, as for the same thing done on a screen. Asked before the work: it
 * looks on a connection of its own.
 */
async function gate(services: Services, as: Parameters<typeof runAs>[1], asked: OwnerAsk) {
  const endpoint =
    asked.kind === 'question'
      ? insightsApi.ask
      : asked.kind === 'price' || asked.kind === 'yes'
        ? catalogApi.applyPrices
        : null
  if (!endpoint || !services.entitlement) return
  const closingHour = await runAs(services, as, async (ctx) => (await getBranch(ctx)).closingHour)
  await services.entitlement({ endpoint, companyId: as.companyId, closingHour })
}

/** One turn from start to end: as the person, or a plain no where they may not. */
export async function replyTo(
  services: Services,
  where: { companyId: string; branchId: string },
  turn: OwnerTurn,
): Promise<string> {
  const t = OWNER[turn.language]
  const actor = await withSystem(services.db, (tx) =>
    actorOfUser(
      tx,
      { userId: turn.userId, companyId: where.companyId, epoch: turn.epoch },
      services.clock.now(),
    ),
  )
  if (!actor) {
    await runAs(services, { ...where, actor: SYSTEM_ACTOR }, (ctx) =>
      ctx.tx.deleteFrom('inbox.ownerPhone').where('userId', '=', turn.userId).execute(),
    )
    return t.unlinked
  }
  try {
    await gate(services, { ...where, actor }, turn.asked)
    return await runAs(services, { ...where, actor }, (ctx) => answerOwner(ctx, turn))
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    if (error.status === 403 && error.code === 'forbidden') return t.not_allowed
    return fillMessage(t.failed, { why: error.message })
  }
}
