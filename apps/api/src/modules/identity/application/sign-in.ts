import type { BodyOf, identityApi, ResponseInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { companyKey } from '../../../platform/company-key.ts'
import { hashSecret, unseal, verifySecret, verifyTotp } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { createSession, setSessionCookie } from '../../../platform/session.ts'
import { attempt, clearFailures, forgive } from './guard.ts'
import { endSessions, useRecoveryCode } from './recovery.ts'

const SESSION_DAYS = 30
let decoy: string | null = null

export async function openUserSession(ctx: PublicCtx, user: { id: string; companyId: string }) {
  const expiresAt = new Date(ctx.now.getTime() + SESSION_DAYS * 86_400_000)
  const token = await withSystem(ctx.services.db, (tx) =>
    createSession(tx, {
      id: newId(ctx.now.getTime()),
      companyId: user.companyId,
      kind: 'user',
      subjectId: user.id,
      expiresAt,
    }),
  )
  setSessionCookie(ctx.reply, 'user', token, expiresAt, ctx.request.protocol === 'https')
  return { token, expiresAt: expiresAt.toISOString() }
}

export async function signIn(
  ctx: PublicCtx,
  input: BodyOf<typeof identityApi.login>,
): Promise<ResponseInput<typeof identityApi.login>> {
  const { db, config } = ctx.services
  const email = input.email.toLowerCase()
  // By address too, so that a stranger guessing does not lock the person out of their own office. The limit for the
  // email alone is higher and stops guessing from many addresses, and the one for the address alone stops one password
  // being tried on many people.
  const subject = `login:${email}:${ctx.request.ip}`
  const tries = await attempt(
    db,
    [
      { subject },
      { subject: `login:${email}`, max: 40, day: 200 },
      { subject: `login-from:${ctx.request.ip}`, max: 60 },
    ],
    ctx.now,
  )
  const fail = async () => new AppError(401, 'wrong_login', 'The email or password is not right')

  const candidates = await withSystem(db, (tx) =>
    tx
      .selectFrom('identity.appUser as u')
      .innerJoin('identity.company as c', 'c.id', 'u.companyId')
      .select(['u.id', 'u.companyId', 'u.passwordHash', 'u.totpSecret', 'c.name as companyName'])
      .where((eb) => eb(eb.fn('lower', ['u.email']), '=', input.email.toLowerCase()))
      .where('u.status', '=', 'active')
      .where('u.deletedAt', 'is', null)
      .where('c.status', '<>', 'closed')
      .execute(),
  )
  if (candidates.length === 0) {
    // Takes as long as a real check, so response time does not reveal which emails exist.
    decoy ??= await hashSecret('decoy', config.scryptCost)
    await verifySecret(input.password, decoy)
    throw await fail()
  }
  const matches = []
  for (const user of candidates) {
    if (await verifySecret(input.password, user.passwordHash)) matches.push(user)
  }
  const user = input.companyId ? matches.find((m) => m.companyId === input.companyId) : matches[0]
  if (!user) throw await fail()
  if (!input.companyId && matches.length > 1) {
    await forgive(db, tries)
    return {
      next: 'choose_company',
      companies: matches.map((m) => ({ id: m.companyId, name: m.companyName })),
    }
  }
  if (user.totpSecret) {
    if (!input.code) {
      await forgive(db, tries)
      return { next: 'code' }
    }
    if (/^\d{6}$/.test(input.code)) {
      const key = await withSystem(db, (tx) => companyKey(tx, ctx.services, user.companyId))
      if (!verifyTotp(unseal(user.totpSecret, key, user.companyId), input.code, ctx.now)) throw await fail()
    } else {
      // The phone is gone: a recovery code, which also throws out whoever has the old sessions.
      const used = await runAs(
        ctx.services,
        { companyId: user.companyId, actor: { ...SYSTEM_ACTOR, name: input.email } },
        async (c) => {
          if (!(await useRecoveryCode(c, user.id, input.code as string))) return false
          await endSessions(c, user.id)
          return true
        },
      )
      if (!used) throw await fail()
    }
  }
  await forgive(db, tries)
  await clearFailures(db, subject)
  return { next: 'done', ...(await openUserSession(ctx, user)) }
}
