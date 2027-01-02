import type {
  BodyOf,
  OperatorMember,
  OperatorMemberChange,
  OperatorRole,
  operatorStaffApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { sql } from 'kysely'
import { hashSecret, verifySecret } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import type { StaffCtx } from './staff-context.ts'

const ok = { ok: true as const }

/** One change of the staff list at a time, so that the last owner cannot be removed by two people at once. */
const lockStaff = (ctx: StaffCtx) =>
  sql`select pg_advisory_xact_lock(hashtextextended('operator.staff', 0))`.execute(ctx.tx)

const columns = ['id', 'name', 'email', 'role', 'totpSecret', 'disabledAt', 'createdAt'] as const

const toMember = (row: {
  id: string
  name: string
  email: string
  role: string
  totpSecret: string | null
  disabledAt: string | null
  createdAt: string
}): OperatorMember => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role as OperatorRole,
  twoStep: row.totpSecret !== null,
  disabled: row.disabledAt !== null,
  createdAt: row.createdAt,
})

export async function me(ctx: StaffCtx) {
  const row = await ctx.tx
    .selectFrom('operator.staff as s')
    .leftJoin('operator.reseller as r', 'r.id', 's.resellerId')
    .select(['s.id', 's.name', 's.email', 's.role', 'r.name as resellerName', 's.resellerId'])
    .where('s.id', '=', ctx.staff.id)
    .executeTakeFirstOrThrow()
  return { ...row, role: row.role as OperatorRole }
}

export async function signOut(ctx: StaffCtx) {
  if (ctx.staff.sessionId) {
    await ctx.tx
      .updateTable('platform.session')
      .set({ revokedAt: ctx.now.toISOString() })
      .where('id', '=', ctx.staff.sessionId)
      .execute()
  }
  return ok
}

const endSessions = (ctx: StaffCtx, staffId: string, keep: string | null = null) =>
  ctx.tx
    .updateTable('platform.session')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('kind', '=', 'operator')
    .where('subjectId', '=', staffId)
    .where('revokedAt', 'is', null)
    .where('id', '<>', keep ?? '00000000-0000-0000-0000-000000000000')
    .execute()

export async function changePassword(
  ctx: StaffCtx,
  input: BodyOf<typeof operatorStaffApi.changeOperatorPassword>,
) {
  const row = await ctx.tx
    .selectFrom('operator.staff')
    .select('passwordHash')
    .where('id', '=', ctx.staff.id)
    .executeTakeFirstOrThrow()
  if (!(await verifySecret(input.current, row.passwordHash))) {
    throw invalid('wrong_password', 'The current password is not right')
  }
  await ctx.tx
    .updateTable('operator.staff')
    .set({ passwordHash: await hashSecret(input.next, ctx.services.config.scryptCost) })
    .where('id', '=', ctx.staff.id)
    .execute()
  await endSessions(ctx, ctx.staff.id, ctx.staff.sessionId)
  await ctx.log('password_changed')
  return ok
}

export async function listStaff(ctx: StaffCtx): Promise<OperatorMember[]> {
  ctx.require('staff')
  const rows = await ctx.tx
    .selectFrom('operator.staff')
    .select(columns)
    .where('resellerId', ctx.staff.resellerId ? '=' : 'is', ctx.staff.resellerId)
    .orderBy('createdAt')
    .execute()
  return rows.map(toMember)
}

const taken = (ctx: StaffCtx, email: string, exceptId: string | null) =>
  ctx.tx
    .selectFrom('operator.staff')
    .select('id')
    .where((eb) => eb(eb.fn('lower', ['email']), '=', email.toLowerCase()))
    .where('id', '<>', exceptId ?? '00000000-0000-0000-0000-000000000000')
    .executeTakeFirst()

export async function createStaff(
  ctx: StaffCtx,
  input: BodyOf<typeof operatorStaffApi.createStaff>,
): Promise<OperatorMember> {
  ctx.require('staff')
  if (!input.password) throw invalid('password_needed', 'Give the new person a first password')
  await lockStaff(ctx)
  if (await taken(ctx, input.email, null)) throw conflict('email_taken', 'Somebody already uses this email')
  const row = await ctx.tx
    .insertInto('operator.staff')
    .values({
      id: ctx.newId(),
      name: input.name,
      email: input.email,
      role: input.role,
      resellerId: ctx.staff.resellerId,
      passwordHash: await hashSecret(input.password, ctx.services.config.scryptCost),
    })
    .returning(columns)
    .executeTakeFirstOrThrow()
  await ctx.log('staff_added', { details: { email: input.email, role: input.role } })
  return toMember(row)
}

export async function updateStaff(
  ctx: StaffCtx,
  id: string,
  input: OperatorMemberChange,
): Promise<OperatorMember> {
  ctx.require('staff')
  await lockStaff(ctx)
  const before = await ctx.tx
    .selectFrom('operator.staff')
    .select(columns)
    .where('id', '=', id)
    .where('resellerId', ctx.staff.resellerId ? '=' : 'is', ctx.staff.resellerId)
    .executeTakeFirst()
  if (!before) throw notFound('Person')
  if (await taken(ctx, input.email, id)) throw conflict('email_taken', 'Somebody already uses this email')
  const losesOwner =
    before.role === 'owner' && !before.disabledAt && (input.role !== 'owner' || input.disabled)
  if (losesOwner) {
    const other = await ctx.tx
      .selectFrom('operator.staff')
      .select('id')
      .where('role', '=', 'owner')
      .where('resellerId', ctx.staff.resellerId ? '=' : 'is', ctx.staff.resellerId)
      .where('disabledAt', 'is', null)
      .where('id', '<>', id)
      .executeTakeFirst()
    if (!other) throw conflict('last_owner', 'At least one owner must stay')
  }
  const row = await ctx.tx
    .updateTable('operator.staff')
    .set({
      name: input.name,
      email: input.email,
      role: input.role,
      disabledAt: input.disabled ? (before.disabledAt ?? ctx.now.toISOString()) : null,
      ...(input.password
        ? { passwordHash: await hashSecret(input.password, ctx.services.config.scryptCost) }
        : {}),
      ...(input.resetTwoStep ? { totpSecret: null, totpLastStep: null } : {}),
    })
    .where('id', '=', id)
    .returning(columns)
    .executeTakeFirstOrThrow()
  if (input.disabled || input.password || input.resetTwoStep) {
    await endSessions(ctx, id, id === ctx.staff.id ? ctx.staff.sessionId : null)
  }
  await ctx.log('staff_changed', {
    details: { email: input.email, role: input.role, disabled: input.disabled, reset: input.resetTwoStep },
  })
  return toMember(row)
}

/** The first account of a new installation, made on the command line of the cloud. */
export async function createFirstOwner(
  services: Services,
  input: { email: string; name: string; password: string },
): Promise<void> {
  const passwordHash = await hashSecret(input.password, services.config.scryptCost)
  await withSystem(services.db, async (tx) => {
    const now = services.clock.now()
    await tx
      .insertInto('operator.staff')
      .values({ id: newId(now.getTime()), name: input.name, email: input.email, role: 'owner', passwordHash })
      .execute()
    // From here on the installation sells: new companies start on a trial.
    await tx.updateTable('operator.business').set({ selling: true }).execute()
  })
}
