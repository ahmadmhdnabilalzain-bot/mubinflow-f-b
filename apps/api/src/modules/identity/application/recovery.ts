import { randomInt } from 'node:crypto'
import type { BodyOf, identityApi } from '@mubinflow/contracts'

import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashSecret, hashToken, newToken, verifySecret } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { canSendResetLinks, resetSenderOf } from '../infrastructure/reset-sender.ts'
import { attempt, clearFailures, forgive } from './guard.ts'
import { listUsers, requireWithin } from './users.ts'

/** Getting back into an account: a forgotten password, a lost phone, or both. */

const RESET_MINUTES = 30
const ANSWER_AFTER_MS = 400
const CODES = 10
/** No 0, O, 1, I or L: codes are copied from paper. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

const random = (length: number) => Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')
/** With the company's key, so a server in the venue can check a code made in the cloud. */
const codeHash = (ctx: Ctx, userId: string, code: string) =>
  ctx.keyedHash(`identity.recovery:${userId}:${plain(code)}`)

interface Account {
  id: string
  companyId: string
  name: string
  language: string
  passwordHash: string | null
  companyName: string
}

const passwordMark = (hash: string | null) => hashToken(hash ?? '')

/** Everybody who signs in with this address. The same address can work for several companies. */
const accountsOf = (services: Services, email: string): Promise<Account[]> =>
  withSystem(services.db, (tx) =>
    tx
      .selectFrom('identity.appUser as u')
      .innerJoin('identity.company as c', 'c.id', 'u.companyId')
      .select(['u.id', 'u.companyId', 'u.name', 'u.language', 'u.passwordHash', 'c.name as companyName'])
      .where((eb) => eb(eb.fn('lower', ['u.email']), '=', email.toLowerCase()))
      .where('u.status', '=', 'active')
      .where('u.deletedAt', 'is', null)
      .where('c.status', '<>', 'closed')
      .execute(),
  )

const asAccount = <T>(services: Services, account: Account, work: (ctx: Ctx) => Promise<T>) =>
  runAs(services, { companyId: account.companyId, actor: { ...SYSTEM_ACTOR, name: account.name } }, work)

/** Ends every session a person has, on this server now and on the others when the change reaches them. */
export async function endSessions(ctx: Ctx, userId: string): Promise<void> {
  await ctx.tx
    .updateTable('identity.appUser')
    .set((eb) => ({ sessionEpoch: eb('sessionEpoch', '+', 1) }))
    .where('id', '=', userId)
    .execute()
}

/**
 * Sends a link to whoever has an account with this address. The answer is the same for every address: it only says
 * whether this server can send email at all.
 */
export async function requestPasswordReset(ctx: PublicCtx, email: string) {
  const { services } = ctx
  // Every request counts, whether or not there is such an address: nothing is forgiven.
  await attempt(
    services.side,
    [{ subject: `reset:${email.toLowerCase()}` }, { subject: `reset-ip:${ctx.request.ip}`, max: 20 }],
    ctx.now,
  )
  // Every answer takes at least this long, so that the writing done for a known address does not show.
  const floor = new Promise((resolve) => setTimeout(resolve, ANSWER_AFTER_MS))
  if (!(await canSendResetLinks(services))) return { ok: true as const, channel: 'none' as const }
  for (const account of await accountsOf(services, email)) {
    const token = newToken()
    const sender = await asAccount(services, account, async (c) => {
      // Only the latest link works.
      await c.tx
        .updateTable('identity.passwordReset')
        .set({ usedAt: c.now.toISOString() })
        .where('userId', '=', account.id)
        .where('usedAt', 'is', null)
        .execute()
      await c.tx
        .insertInto('identity.passwordReset')
        .values({
          id: c.newId(),
          companyId: account.companyId,
          userId: account.id,
          tokenHash: hashToken(token),
          passwordMarkHash: passwordMark(account.passwordHash),
          expiresAt: new Date(c.now.getTime() + RESET_MINUTES * 60_000).toISOString(),
        })
        .execute()
      await c.audit('identity.password_reset_asked', { entity: 'user', entityId: account.id })
      return resetSenderOf(c)
    })
    // Not waited for: how long sending takes must not tell whether there was anybody to send to.
    void sender
      .send({
        email,
        language: account.language === 'ar' ? 'ar' : 'en',
        companyName: account.companyName,
        link: `${services.guestUrl()}/reset-password?token=${token}`,
      })
      .catch((error: unknown) => services.log.warn({ err: error }, 'A password reset link was not sent'))
  }
  await floor
  return { ok: true as const, channel: 'email' as const }
}

async function setPassword(ctx: Ctx, userId: string, password: string): Promise<void> {
  await ctx.tx
    .updateTable('identity.appUser')
    .set({ passwordHash: await hashSecret(password, ctx.services.config.scryptCost) })
    .where('id', '=', userId)
    .execute()
  await endSessions(ctx, userId)
  await ctx.audit('identity.password_reset', { entity: 'user', entityId: userId })
  await ctx.notify({
    kind: 'identity.password_was_reset',
    severity: 'warning',
    permission: 'identity.manage_users',
    params: { name: ctx.actor.name },
    link: '/settings/people',
    dedupeKey: `identity.reset:${userId}:${ctx.now.toISOString()}`,
  })
}

export async function resetPassword(ctx: PublicCtx, input: BodyOf<typeof identityApi.resetPassword>) {
  const { services } = ctx
  const tries = await attempt(services.side, [{ subject: `reset-use:${ctx.request.ip}` }], ctx.now)
  const found = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('identity.passwordReset as r')
      .innerJoin('identity.appUser as u', 'u.id', 'r.userId')
      .select(['r.id', 'r.userId', 'r.companyId', 'r.passwordMarkHash', 'u.name', 'u.passwordHash'])
      .where('r.tokenHash', '=', hashToken(input.token))
      .where('u.status', '=', 'active')
      .where('u.deletedAt', 'is', null)
      .executeTakeFirst(),
  )
  const expired = new AppError(410, 'link_expired', 'This link no longer works. Ask for a new one')
  if (!found || found.passwordMarkHash !== passwordMark(found.passwordHash)) throw expired
  await runAs(
    services,
    { companyId: found.companyId, actor: { ...SYSTEM_ACTOR, name: found.name } },
    async (c) => {
      // Used up in the same step that checks it, so a link works once however fast it is pressed.
      const used = await c.tx
        .updateTable('identity.passwordReset')
        .set({ usedAt: c.now.toISOString() })
        .where('id', '=', found.id)
        .where('usedAt', 'is', null)
        .where('expiresAt', '>', c.now.toISOString())
        .returning('id')
        .executeTakeFirst()
      if (!used) throw expired
      await setPassword(c, found.userId, input.password)
    },
  )
  await forgive(services.side, tries)
  return { ok: true as const }
}

/** Marks a recovery code used. False when it is not one of this person's unused codes. */
export async function useRecoveryCode(ctx: Ctx, userId: string, code: string): Promise<boolean> {
  const used = await ctx.tx
    .updateTable('identity.recoveryCode')
    .set({ usedAt: ctx.now.toISOString() })
    .where('userId', '=', userId)
    .where('codeHash', '=', await codeHash(ctx, userId, code))
    .where('usedAt', 'is', null)
    .where('deletedAt', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!used) return false
  await ctx.audit('identity.recovery_code_used', { entity: 'user', entityId: userId })
  return true
}

/** A new password with a recovery code instead of an email: works where nothing can be sent. */
export async function recover(ctx: PublicCtx, input: BodyOf<typeof identityApi.recover>) {
  const { services } = ctx
  const email = input.email.toLowerCase()
  // Counted before the code is looked at, as a sign-in is, so that guesses sent at once cannot slip under the limit.
  const tries = await attempt(
    services.side,
    [
      { subject: `recover:${email}`, day: 40 },
      { subject: `recover-from:${ctx.request.ip}`, max: 30 },
    ],
    ctx.now,
  )
  for (const account of await accountsOf(services, input.email)) {
    const done = await asAccount(services, account, async (c) => {
      if (!(await useRecoveryCode(c, account.id, input.recoveryCode))) return false
      await setPassword(c, account.id, input.password)
      return true
    })
    if (done) {
      await forgive(services.side, tries)
      await clearFailures(services.side, `recover:${email}`)
      await clearFailures(services.side, `login:${email}`)
      await clearFailures(services.side, `login:${email}:${ctx.request.ip}`)
      return { ok: true as const }
    }
  }
  throw new AppError(401, 'wrong_recovery', 'The email or the recovery code is not right')
}

/** Replaces a person's recovery codes. They are shown once. */
export async function makeRecoveryCodes(ctx: Ctx, userId: string): Promise<string[]> {
  await ctx.tx
    .updateTable('identity.recoveryCode')
    .set({ deletedAt: ctx.now.toISOString() })
    .where('userId', '=', userId)
    .where('deletedAt', 'is', null)
    .execute()
  const codes = Array.from({ length: CODES }, () => `${random(5)}-${random(5)}`)
  await ctx.tx
    .insertInto('identity.recoveryCode')
    .values(
      await Promise.all(
        codes.map(async (code) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          userId,
          codeHash: await codeHash(ctx, userId, code),
        })),
      ),
    )
    .execute()
  await ctx.audit('identity.recovery_codes_made', { entity: 'user', entityId: userId })
  return codes
}

const me = (ctx: Ctx) => {
  if (ctx.actor.kind !== 'user' || !ctx.actor.id) throw invalid('person_needed', 'Sign in as yourself')
  // Keys to the account are not for a screen that anybody with a four digit PIN can walk up to.
  if (ctx.actor.deviceId) {
    throw new AppError(403, 'password_needed', 'Sign in with your email and password to do this')
  }
  return ctx.actor.id
}

export async function newRecoveryCodes(ctx: Ctx, password: string) {
  const userId = me(ctx)
  // A screen left open must not be enough to make keys for later.
  const { passwordHash } = await ctx.tx
    .selectFrom('identity.appUser')
    .select('passwordHash')
    .where('id', '=', userId)
    .executeTakeFirstOrThrow()
  // On the side connections: this request already holds a transaction.
  const tries = await attempt(ctx.services.side, [{ subject: `codes:${userId}` }], ctx.now)
  if (!(await verifySecret(password, passwordHash))) {
    throw new AppError(422, 'wrong_password', 'The password is not right')
  }
  await forgive(ctx.services.side, tries)
  return { codes: await makeRecoveryCodes(ctx, userId) }
}

export async function recoveryStatus(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('identity.recoveryCode')
    .select('id')
    .where('userId', '=', me(ctx))
    .where('usedAt', 'is', null)
    .where('deletedAt', 'is', null)
    .execute()
  return { left: rows.length }
}

async function forgetSecondFactor(ctx: Ctx, userId: string): Promise<void> {
  await ctx.tx.updateTable('identity.appUser').set({ totpSecret: null }).where('id', '=', userId).execute()
  await ctx.tx
    .updateTable('identity.recoveryCode')
    .set({ deletedAt: ctx.now.toISOString() })
    .where('userId', '=', userId)
    .where('deletedAt', 'is', null)
    .execute()
  await endSessions(ctx, userId)
}

/** A manager takes the second step off somebody who lost their phone. Only an owner can do it for an owner. */
export async function resetTwoStep(ctx: Ctx, userId: string) {
  const user = await ctx.tx
    .selectFrom('identity.appUser')
    .select('id')
    .where('id', '=', userId)
    .where('deletedAt', 'is', null)
    .executeTakeFirst()
  if (!user) throw notFound('Person')
  const [person] = await listUsers(ctx, userId)
  const roles = person?.roles ?? []
  if (roles.some((r) => r.builtinRole === 'owner') && !ctx.can('identity.manage_company')) {
    throw invalid('owner_only', 'Only an owner can change an owner')
  }
  // Nobody takes over an account that can do more than they can.
  await requireWithin(ctx, roles)
  await forgetSecondFactor(ctx, userId)
  await ctx.audit('identity.two_step_reset', { entity: 'user', entityId: userId })
  await ctx.live('identity', { id: userId, branchId: null })
  return { ok: true as const }
}

/**
 * For whoever runs the server itself, when nobody can get in: gives every account of the address a temporary
 * password and takes the second step off. Needs no internet.
 */
export async function recoverFromServer(services: Services, email: string) {
  const results: { companyName: string; name: string; password: string }[] = []
  for (const account of await accountsOf(services, email)) {
    const password = `${random(4)}-${random(4)}-${random(4)}`.toLowerCase()
    await asAccount(services, account, async (ctx) => {
      await forgetSecondFactor(ctx, account.id)
      await setPassword(ctx, account.id, password)
    })
    await clearFailures(services.side, `login:${email.toLowerCase()}`)
    results.push({ companyName: account.companyName, name: account.name, password })
  }
  return results
}
