import type { BodyOf, identityApi, Me } from '@mubinflow/contracts'
import { isSupport, reachesBranch, runsTheOffice, TWO_STEP_SETTING } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { newTotpSecret, verifyTotp } from '../../../platform/crypto.ts'
import { AppError } from '../../../platform/errors.ts'
import { getCompany, listBranches, listBrands } from './branches.ts'
import { makeRecoveryCodes } from './recovery.ts'

const ok = { ok: true as const }

export async function getMe(ctx: Ctx): Promise<Me> {
  // Support looking in is nobody of the company.
  const user = isSupport(ctx.actor)
    ? {
        id: ctx.actor.id as string,
        name: ctx.actor.name,
        language: 'en' as const,
        email: null,
        totpSecret: null,
      }
    : await ctx.tx
        .selectFrom('identity.appUser')
        .select(['id', 'name', 'language', 'email', 'totpSecret'])
        .where('id', '=', ctx.actor.id)
        .executeTakeFirstOrThrow()
  const device = ctx.actor.deviceId
    ? await ctx.tx
        .selectFrom('identity.device')
        .select(['id', 'name', 'kind', 'branchId'])
        .where('id', '=', ctx.actor.deviceId)
        .executeTakeFirst()
    : undefined
  const all = await listBranches(ctx)
  const branches = all.filter((b) => reachesBranch(ctx.actor, b.id))
  const inEach = [...ctx.actor.byBranch.values()]
    .flatMap((set) => [...set])
    .filter((p) => all.every((b) => ctx.actor.byBranch.get(b.id)?.has(p)))
  const { totpSecret, ...about } = user
  const suggest = !totpSecret && !ctx.actor.deviceId && runsTheOffice(ctx.actor)
  return {
    user: about,
    twoStep: ctx.actor.data.twoStepDue ? ('required' as const) : suggest ? ('suggested' as const) : null,
    company: await getCompany(ctx),
    branches: device ? branches.filter((b) => b.id === device.branchId) : branches,
    brands: await listBrands(ctx),
    permissions: [...ctx.actor.everywhere],
    wholeCompany: [...new Set([...ctx.actor.everywhere, ...inEach])],
    branchPermissions: Object.fromEntries([...ctx.actor.byBranch].map(([id, set]) => [id, [...set]])),
    device: device ?? null,
    node: ctx.services.config.nodeKind,
  }
}

export async function saveSecurity(ctx: Ctx, input: BodyOf<typeof identityApi.saveSecurity>) {
  if (input.twoStepRequired) {
    const me = await ctx.tx
      .selectFrom('identity.appUser')
      .select('totpSecret')
      .where('id', '=', ctx.actor.id)
      .executeTakeFirstOrThrow()
    // Proof that it works, and that the person switching it on does not shut themselves out.
    if (!me.totpSecret) {
      throw new AppError(422, 'two_step_first', 'Set up two-step sign-in for yourself first')
    }
  }
  await ctx.saveSetting(TWO_STEP_SETTING, input.twoStepRequired, null)
  await ctx.audit('identity.security_changed', { entity: 'company', entityId: ctx.companyId, details: input })
  await ctx.live('identity', { branchId: null })
  return ok
}

export async function signOut(ctx: Ctx) {
  if (ctx.actor.sessionId) {
    await ctx.tx
      .updateTable('platform.session')
      .set({ revokedAt: ctx.now.toISOString() })
      .where('id', '=', ctx.actor.sessionId)
      .execute()
  }
  return ok
}

export async function setLanguage(ctx: Ctx, language: 'en' | 'ar') {
  await ctx.tx.updateTable('identity.appUser').set({ language }).where('id', '=', ctx.actor.id).execute()
  return ok
}

/** Sign-in settings are not for a screen that anybody with a four digit PIN can walk up to. */
function requirePasswordSession(ctx: Ctx): void {
  if (ctx.actor.deviceId) {
    throw new AppError(403, 'password_needed', 'Sign in with your email and password to do this')
  }
}

export async function startTwoStep(ctx: Ctx) {
  requirePasswordSession(ctx)
  const secret = newTotpSecret()
  const label = encodeURIComponent(`MubinFlow:${ctx.actor.name}`)
  return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=MubinFlow` }
}

export async function confirmTwoStep(ctx: Ctx, input: BodyOf<typeof identityApi.confirmTwoStep>) {
  requirePasswordSession(ctx)
  const user = await ctx.tx
    .selectFrom('identity.appUser')
    .select('totpSecret')
    .where('id', '=', ctx.actor.id)
    .executeTakeFirstOrThrow()
  // Somebody at an unlocked screen must not be able to move the second factor to their own phone.
  if (user.totpSecret) {
    if (!input.currentCode) {
      throw new AppError(422, 'current_code_needed', 'Enter a code from the phone you use now')
    }
    const [current = ''] = await ctx.unseal([user.totpSecret])
    if (!verifyTotp(current, input.currentCode, ctx.now)) {
      throw new AppError(422, 'wrong_code', 'This code is not right. Check the time on your phone.')
    }
  }
  if (!/^[A-Z2-7]{32}$/.test(input.secret) || !verifyTotp(input.secret, input.code, ctx.now)) {
    throw new AppError(422, 'wrong_code', 'This code is not right. Check the time on your phone.')
  }
  await ctx.tx
    .updateTable('identity.appUser')
    .set({ totpSecret: await ctx.seal(input.secret) })
    .where('id', '=', ctx.actor.id)
    .execute()
  await ctx.live('identity', { branchId: null })
  await ctx.audit('identity.two_step_on', {
    entity: 'user',
    ...(ctx.actor.id ? { entityId: ctx.actor.id } : {}),
  })
  // For the day the phone is lost. Shown once.
  return { ok: true as const, recoveryCodes: await makeRecoveryCodes(ctx, ctx.actor.id as string) }
}
