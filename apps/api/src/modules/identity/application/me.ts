import type { BodyOf, identityApi, Me } from '@mubinflow/contracts'
import { isSupport, reachesBranch } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { newTotpSecret, verifyTotp } from '../../../platform/crypto.ts'
import { AppError } from '../../../platform/errors.ts'
import { getCompany, listBranches, listBrands } from './branches.ts'

const ok = { ok: true as const }

export async function getMe(ctx: Ctx): Promise<Me> {
  // Support looking in is nobody of the company.
  const user = isSupport(ctx.actor)
    ? { id: ctx.actor.id as string, name: ctx.actor.name, language: 'en' as const, email: null }
    : await ctx.tx
        .selectFrom('identity.appUser')
        .select(['id', 'name', 'language', 'email'])
        .where('id', '=', ctx.actor.id)
        .executeTakeFirstOrThrow()
  const device = ctx.actor.deviceId
    ? await ctx.tx
        .selectFrom('identity.device')
        .select(['id', 'name', 'kind', 'branchId'])
        .where('id', '=', ctx.actor.deviceId)
        .executeTakeFirst()
    : undefined
  const branches = (await listBranches(ctx)).filter((b) => reachesBranch(ctx.actor, b.id))
  return {
    user,
    company: await getCompany(ctx),
    branches: device ? branches.filter((b) => b.id === device.branchId) : branches,
    brands: await listBrands(ctx),
    permissions: [...ctx.actor.everywhere],
    branchPermissions: Object.fromEntries([...ctx.actor.byBranch].map(([id, set]) => [id, [...set]])),
    device: device ?? null,
    node: ctx.services.config.nodeKind,
  }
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

export async function startTwoStep(ctx: Ctx) {
  const secret = newTotpSecret()
  const label = encodeURIComponent(`MubinFlow:${ctx.actor.name}`)
  return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=MubinFlow` }
}

export async function confirmTwoStep(ctx: Ctx, input: BodyOf<typeof identityApi.confirmTwoStep>) {
  if (!/^[A-Z2-7]{32}$/.test(input.secret) || !verifyTotp(input.secret, input.code, ctx.now)) {
    throw new AppError(422, 'wrong_code', 'This code is not right. Check the time on your phone.')
  }
  await ctx.tx
    .updateTable('identity.appUser')
    .set({ totpSecret: await ctx.seal(input.secret) })
    .where('id', '=', ctx.actor.id)
    .execute()
  await ctx.audit('identity.two_step_on', {
    entity: 'user',
    ...(ctx.actor.id ? { entityId: ctx.actor.id } : {}),
  })
  return ok
}
