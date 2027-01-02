import type { BodyOf, identityApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashSecret } from '../../../platform/crypto.ts'
import { type Database, withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { createBranch } from './branches.ts'
import { openUserSession } from './sign-in.ts'

type SignUp = BodyOf<typeof identityApi.signUp>

/** Creates a company, its first brand and branch, and the owner. Also used by the operator console and demo data. */
export async function createCompany(
  services: Services,
  input: SignUp,
  /** services.side when the caller already holds a connection. */
  pool: Database = services.db,
): Promise<{ companyId: string; branchId: string; userId: string }> {
  const companyId = newId(services.clock.now().getTime())
  const passwordHash = await hashSecret(input.password, services.config.scryptCost)
  const work = async (ctx: Ctx) => {
    await ctx.tx
      .insertInto('identity.company')
      .values({
        id: companyId,
        name: input.companyName,
        legalName: input.companyName,
        language: input.language,
      })
      .execute()
    await ctx.tx
      .insertInto('identity.brand')
      .values({ id: ctx.newId(), companyId, name: input.companyName })
      .execute()
    const userId = ctx.newId()
    await ctx.tx
      .insertInto('identity.appUser')
      .values({
        id: userId,
        companyId,
        name: input.ownerName,
        email: input.email,
        phone: input.phone || null,
        language: input.language,
        passwordHash,
      })
      .execute()
    await ctx.tx
      .insertInto('identity.userRole')
      .values({ id: ctx.newId(), companyId, userId, builtinRole: 'owner' })
      .execute()
    await ctx.emit('identity.company_created', { companyId })
    const branch = await createBranch(ctx, input.branch)
    await ctx.audit('identity.company_created', { entity: 'company', entityId: companyId })
    return { companyId, branchId: branch.id, userId }
  }
  return runAs(services, { companyId, actor: SYSTEM_ACTOR }, work, pool)
}

export async function signUp(ctx: PublicCtx, input: SignUp) {
  // A server in a venue works for one company: the first one created on it, or the one it was connected to.
  if (ctx.services.config.nodeKind === 'venue' && (await hasCompany(ctx.services))) {
    throw new AppError(403, 'sign_up_closed', 'New companies are created in the cloud')
  }
  const { companyId, userId } = await createCompany(ctx.services, input)
  return openUserSession(ctx, { id: userId, companyId })
}

async function hasCompany(services: Services): Promise<boolean> {
  const first = await withSystem(services.db, (tx) =>
    tx.selectFrom('identity.company').select('id').limit(1).executeTakeFirst(),
  )
  return first !== undefined
}
