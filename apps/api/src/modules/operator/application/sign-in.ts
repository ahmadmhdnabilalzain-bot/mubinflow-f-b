import type { BodyOf, operatorAuthApi, ResponseInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { hashSecret, newTotpSecret, seal, totpCode, unseal, verifySecret } from '../../../platform/crypto.ts'
import { json, type Tx, withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { createSession, setSessionCookie } from '../../../platform/session.ts'
import { attempt, clearFailures, forgive } from '../../identity/index.ts'

const SESSION_HOURS = 12
let decoy: string | null = null

const wrong = () => new AppError(401, 'wrong_login', 'The email or password is not right')

/** Which thirty seconds the code belongs to, or null when it is not a code of this secret around now. */
function stepOf(secret: string, code: string, at: Date): number | null {
  const step = [-1, 0, 1].find((s) => totpCode(secret, at, s) === code)
  return step === undefined ? null : Math.floor(at.getTime() / 30_000) + step
}

/**
 * Finds the member of staff by email and password. The try is counted before the password is looked at, and stays counted
 * until forgive() is called with `tries`.
 */
async function check(ctx: PublicCtx, email: string, password: string) {
  const { db, config } = ctx.services
  const account = `operator:${email.toLowerCase()}`
  // Counted for this address first, so that a stranger elsewhere cannot easily lock the seller out.
  const subject = `${account}:${ctx.request.ip}`
  const tries = await attempt(
    db,
    [
      { subject },
      { subject: account, max: 40, day: 200 },
      { subject: `operator-from:${ctx.request.ip}`, max: 60 },
    ],
    ctx.now,
  )
  const staff = await withSystem(db, (tx) =>
    tx
      .selectFrom('operator.staff')
      .select(['id', 'passwordHash', 'totpSecret', 'totpLastStep'])
      .where((eb) => eb(eb.fn('lower', ['email']), '=', email.toLowerCase()))
      .where('disabledAt', 'is', null)
      .executeTakeFirst(),
  )
  // Takes as long for an unknown email, so response time does not reveal which ones exist.
  decoy ??= await hashSecret('decoy', config.scryptCost)
  const matches = await verifySecret(password, staff?.passwordHash ?? decoy)
  if (!staff || !matches) throw wrong()
  return { staff, subject, tries }
}

async function open(ctx: PublicCtx, tx: Tx, staffId: string) {
  const expiresAt = new Date(ctx.now.getTime() + SESSION_HOURS * 3_600_000)
  const token = await createSession(tx, {
    id: newId(ctx.now.getTime()),
    companyId: null,
    kind: 'operator',
    subjectId: staffId,
    expiresAt,
  })
  await tx
    .insertInto('operator.log')
    .values({
      id: newId(ctx.now.getTime()),
      at: ctx.now.toISOString(),
      staffId,
      staffName: (
        await tx
          .selectFrom('operator.staff')
          .select('name')
          .where('id', '=', staffId)
          .executeTakeFirstOrThrow()
      ).name,
      action: 'signed_in',
      details: json({}),
    })
    .execute()
  setSessionCookie(ctx.reply, 'operator', token, expiresAt, ctx.request.protocol === 'https')
  return { token, expiresAt: expiresAt.toISOString() }
}

export async function operatorLogin(
  ctx: PublicCtx,
  input: BodyOf<typeof operatorAuthApi.operatorLogin>,
): Promise<ResponseInput<typeof operatorAuthApi.operatorLogin>> {
  const { staff, subject, tries } = await check(ctx, input.email, input.password)
  if (!staff.totpSecret) {
    await forgive(ctx.services.db, tries)
    const secret = newTotpSecret()
    const label = encodeURIComponent(`MubinFlow console:${input.email}`)
    return { next: 'enrol', secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=MubinFlow` }
  }
  if (!input.code) {
    await forgive(ctx.services.db, tries)
    return { next: 'code' }
  }
  const { config, db } = ctx.services
  const step = stepOf(unseal(staff.totpSecret, config.secretKey, staff.id), input.code, ctx.now)
  const session =
    step === null
      ? null
      : await withSystem(db, async (tx) => {
          // Claiming the step makes a code work once, also when two requests arrive together.
          const claimed = await tx
            .updateTable('operator.staff')
            .set({ totpLastStep: step })
            .where('id', '=', staff.id)
            .where((eb) => eb.or([eb('totpLastStep', 'is', null), eb('totpLastStep', '<', step)]))
            .returning('id')
            .executeTakeFirst()
          return claimed ? open(ctx, tx, staff.id) : null
        })
  if (!session) throw new AppError(401, 'wrong_code', 'This code is not right. Check the time on your phone.')
  await forgive(db, tries)
  await clearFailures(db, subject)
  return { next: 'done', ...session }
}

export async function operatorEnrol(ctx: PublicCtx, input: BodyOf<typeof operatorAuthApi.operatorEnrol>) {
  const { staff, subject, tries } = await check(ctx, input.email, input.password)
  const { config, db } = ctx.services
  const step = stepOf(input.secret, input.code, ctx.now)
  const session =
    step === null
      ? null
      : await withSystem(db, async (tx) => {
          // Only while none is set: knowing the password is not enough to replace the second step.
          const saved = await tx
            .updateTable('operator.staff')
            .set({ totpSecret: seal(input.secret, config.secretKey, staff.id), totpLastStep: step })
            .where('id', '=', staff.id)
            .where('totpSecret', 'is', null)
            .returning('id')
            .executeTakeFirst()
          return saved ? open(ctx, tx, staff.id) : null
        })
  if (!session) throw new AppError(422, 'wrong_code', 'This code is not right. Check the time on your phone.')
  await forgive(db, tries)
  await clearFailures(db, subject)
  return session
}
