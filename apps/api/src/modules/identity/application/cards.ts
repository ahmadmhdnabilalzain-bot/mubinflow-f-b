import type { BodyOf, identityApi, ResponseInput, SignInCard } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict, notFound } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { createSession, setSessionCookie } from '../../../platform/session.ts'
import { PIN_SESSION_HOURS, staffAt } from './devices.ts'
import { attempt, clearFailures } from './guard.ts'
import { requireMayTakeOver } from './users.ts'

/** Readers differ in spaces, colons and capitals. The letters and numbers are the card. */
const fingerprint = (ctx: Ctx, code: string) =>
  ctx.keyedHash(`card:${code.toUpperCase().replace(/[^0-9A-Z]/g, '')}`)

export async function listCards(ctx: Ctx, userId: string): Promise<SignInCard[]> {
  const rows = await ctx.tx
    .selectFrom('identity.signInCard')
    .select(['id', 'label', 'createdAt'])
    .where('userId', '=', userId)
    .where('deletedAt', 'is', null)
    .orderBy('createdAt')
    .execute()
  return rows.map((r) => ({ id: r.id, label: r.label, addedAt: r.createdAt }))
}

export async function addCard(
  ctx: Ctx,
  userId: string,
  input: BodyOf<typeof identityApi.addCard>,
): Promise<SignInCard> {
  const person = await requireMayTakeOver(ctx, userId)
  const codeHash = await fingerprint(ctx, input.code)
  await ctx.lock('identity.cards')
  const taken = await ctx.tx
    .selectFrom('identity.signInCard')
    .select('id')
    .where('codeHash', '=', codeHash)
    .where('deletedAt', 'is', null)
    .executeTakeFirst()
  if (taken) throw conflict('card_taken', 'This card is already in use. Remove it from its owner first')
  const row = await ctx.tx
    .insertInto('identity.signInCard')
    .values({ id: ctx.newId(), companyId: ctx.companyId, userId, codeHash, label: input.label })
    .returning(['id', 'label', 'createdAt'])
    .executeTakeFirstOrThrow()
  await ctx.audit('identity.card_added', {
    entity: 'user',
    entityId: userId,
    details: { name: person.name, label: input.label },
  })
  return { id: row.id, label: row.label, addedAt: row.createdAt }
}

export async function removeCard(ctx: Ctx, id: string) {
  const card = await ctx.tx
    .selectFrom('identity.signInCard')
    .select('userId')
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .executeTakeFirst()
  if (!card) throw notFound('Card')
  await requireMayTakeOver(ctx, card.userId)
  const row = await ctx.tx
    .updateTable('identity.signInCard')
    .set({ deletedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('deletedAt', 'is', null)
    .returning(['userId', 'label'])
    .executeTakeFirst()
  if (!row) throw notFound('Card')
  // A lost card: whoever is signed in with it is signed out as well.
  await ctx.tx
    .updateTable('platform.session')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('subjectId', '=', row.userId)
    .where(sql<boolean>`data ->> 'card' = 'true'`)
    .where('revokedAt', 'is', null)
    .execute()
  await ctx.audit('identity.card_removed', {
    entity: 'user',
    entityId: row.userId,
    details: { label: row.label },
  })
  return { ok: true as const }
}

export async function cardLogin(
  ctx: Ctx,
  code: string,
  http: { request: PublicCtx['request']; reply: PublicCtx['reply'] },
): Promise<ResponseInput<typeof identityApi.cardLogin>> {
  const { side } = ctx.services
  const subject = `card:${ctx.actor.deviceId}`
  await attempt(side, [{ subject, day: 100 }], ctx.now)
  const card = await ctx.tx
    .selectFrom('identity.signInCard')
    .select('userId')
    .where('codeHash', '=', await fingerprint(ctx, code))
    .where('deletedAt', 'is', null)
    .executeTakeFirst()
  const staff = card ? await staffAt(ctx) : []
  if (!card || !staff.some((person) => person.id === card.userId)) {
    throw new AppError(401, 'unknown_card', 'This card is not known here')
  }
  await clearFailures(side, subject)
  const expiresAt = new Date(ctx.now.getTime() + PIN_SESSION_HOURS * 3_600_000)
  const token = await createSession(ctx.tx, {
    id: ctx.newId(),
    companyId: ctx.companyId,
    kind: 'user',
    subjectId: card.userId,
    deviceId: ctx.actor.deviceId,
    data: { card: true },
    expiresAt,
  })
  setSessionCookie(http.reply, 'user', token, expiresAt, http.request.protocol === 'https')
  return { token, expiresAt: expiresAt.toISOString() }
}
