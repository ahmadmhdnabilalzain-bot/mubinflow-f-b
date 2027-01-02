import {
  type BuiltinRole,
  type Permission,
  permissionsOf,
  type RoleInput,
  type User,
  type UserInput,
} from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { hashSecret, verifySecret } from '../../../platform/crypto.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { permissionsOfUser } from '../../../platform/session.ts'
import { clearFailures } from './guard.ts'
import { endSessions } from './recovery.ts'

export async function listUsers(ctx: Ctx, onlyId?: string): Promise<User[]> {
  let query = ctx.tx.selectFrom('identity.appUser').selectAll().where('deletedAt', 'is', null).orderBy('name')
  if (onlyId) query = query.where('id', '=', onlyId)
  const users = await query.execute()
  if (users.length === 0) return []
  const roles = await ctx.tx
    .selectFrom('identity.userRole')
    .select(['userId', 'branchId', 'builtinRole', 'roleId'])
    .where(
      'userId',
      'in',
      users.map((u) => u.id),
    )
    .execute()
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    nameAr: u.nameAr,
    email: u.email,
    phone: u.phone,
    language: u.language,
    status: u.status,
    hasPassword: u.passwordHash !== null,
    hasPin: u.pinHash !== null,
    hasTwoStep: u.totpSecret !== null,
    reportDays: u.reportDays,
    roles: roles
      .filter((r) => r.userId === u.id)
      .map((r) => ({
        branchId: r.branchId,
        builtinRole: r.builtinRole as BuiltinRole | null,
        roleId: r.roleId,
      })),
  }))
}

/** Names of everyone who ever worked here, also those who left, so old records keep their names. */
export async function listNames(
  ctx: Ctx,
): Promise<{ id: string; name: string; nameAr: string | null; active: boolean }[]> {
  const rows = await ctx.tx
    .selectFrom('identity.appUser')
    .select(['id', 'name', 'nameAr', 'status', 'deletedAt'])
    .orderBy('name')
    .execute()
  return rows.map(({ status, deletedAt, ...about }) => ({
    ...about,
    active: status === 'active' && !deletedAt,
  }))
}

/** The colleagues who hold this in the branch, by name. To choose who is put in charge of something. */
export async function colleaguesWho(
  ctx: Ctx,
  permission: Permission,
  branchId: string,
): Promise<{ id: string; name: string }[]> {
  const people = await ctx.tx
    .selectFrom('identity.appUser')
    .select(['id', 'name'])
    .where('status', '=', 'active')
    .where('deletedAt', 'is', null)
    .orderBy('name')
    .execute()
  const held = []
  for (const person of people) {
    const has = await permissionsOfUser(ctx.tx, person.id)
    if (has.everywhere.has(permission) || has.byBranch.get(branchId)?.has(permission)) held.push(person)
  }
  return held
}

/** Whether this is a colleague who can be named for work in the branch, such as for a tip. */
export async function mayWorkAt(ctx: Ctx, userId: string, branchId: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('identity.appUser as u')
    .innerJoin('identity.userRole as r', 'r.userId', 'u.id')
    .select('u.id')
    .where('u.id', '=', userId)
    .where('u.status', '=', 'active')
    .where('u.deletedAt', 'is', null)
    .where((eb) => eb.or([eb('r.branchId', 'is', null), eb('r.branchId', '=', branchId)]))
    .executeTakeFirst()
  return row !== undefined
}

async function getUser(ctx: Ctx, id: string): Promise<User> {
  const [user] = await listUsers(ctx, id)
  if (!user) throw notFound('Person')
  return user
}

type Grant = UserInput['roles'][number]

/** Whether the person asking holds this in the branch, or, without one, in every branch. */
const holds = (ctx: Ctx, permission: Permission, branchId: string | null) =>
  ctx.actor.kind === 'system' ||
  ctx.actor.everywhere.has(permission) ||
  (branchId !== null && (ctx.actor.byBranch.get(branchId)?.has(permission) ?? false))

/**
 * Nobody hands out, or takes over, more than they hold themselves. Without this a manager could make themselves an
 * accountant, a manager of one branch could become the manager of all, or either could set the password of somebody with
 * more rights and sign in as them.
 */
export async function requireWithin(ctx: Ctx, roles: Grant[]): Promise<void> {
  const own = roles.flatMap((r) => (r.roleId ? [r.roleId] : []))
  const defined = own.length
    ? await ctx.tx.selectFrom('identity.role').select(['id', 'permissions']).where('id', 'in', own).execute()
    : []
  for (const role of roles) {
    const permissions = role.builtinRole
      ? permissionsOf(role.builtinRole)
      : defined.find((d) => d.id === role.roleId)?.permissions
    if (!permissions) throw notFound('Role')
    const missing = permissions.filter((p) => !holds(ctx, p as Permission, role.branchId))
    if (missing.length)
      throw invalid('role_too_strong', 'You can only give permissions you hold yourself', { missing })
  }
}

async function check(ctx: Ctx, input: UserInput): Promise<void> {
  for (const role of input.roles) {
    if ((role.builtinRole === null) === (role.roleId === null)) {
      throw invalid('role_choice', 'Choose either a standard role or one of your own')
    }
  }
  // Only an owner may create another owner, or a manager could promote themselves.
  if (input.roles.some((r) => r.builtinRole === 'owner') && !ctx.can('identity.manage_company')) {
    throw invalid('owner_only', 'Only an owner can make someone an owner')
  }
  await requireWithin(ctx, input.roles)
  if (input.password && !input.email)
    throw invalid('email_required', 'A password needs an email to sign in with')
}

async function saveRoles(ctx: Ctx, userId: string, input: UserInput): Promise<void> {
  await ctx.tx.deleteFrom('identity.userRole').where('userId', '=', userId).execute()
  await ctx.tx
    .insertInto('identity.userRole')
    .values(input.roles.map((r) => ({ id: ctx.newId(), companyId: ctx.companyId, userId, ...r })))
    .execute()
}

async function secrets(ctx: Ctx, input: UserInput) {
  const cost = ctx.services.config.scryptCost
  return {
    ...(input.password ? { passwordHash: await hashSecret(input.password, cost) } : {}),
    ...(input.pin ? { pinHash: await hashSecret(input.pin, cost) } : {}),
  }
}

const columns = (input: UserInput) => ({
  name: input.name,
  nameAr: input.nameAr ?? null,
  email: input.email ?? null,
  phone: input.phone ?? null,
  language: input.language,
  status: input.status,
  ...(input.reportDays === undefined ? {} : { reportDays: input.reportDays }),
})

const sameName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * Two people called the same cannot be told apart on the sign-in list, and a PIN shared by two puts one's name on what
 * the other approves. Checked against everybody who can still sign in, for what is new: people who already share a
 * name stay editable.
 */
async function assertTellApart(ctx: Ctx, input: UserInput, before: User | null): Promise<void> {
  const newName = !before || sameName(before.name) !== sameName(input.name)
  const pin = input.pin
  if (!newName && !pin) return
  await ctx.lock('identity.tell_apart')
  let query = ctx.tx
    .selectFrom('identity.appUser')
    .select(['name', 'pinHash'])
    .where('status', '=', 'active')
    .where('deletedAt', 'is', null)
  if (before) query = query.where('id', '<>', before.id)
  const others = await query.execute()
  if (newName && others.some((u) => sameName(u.name) === sameName(input.name))) {
    throw conflict('name_taken', 'Somebody here already has this name. Add a family name or an initial')
  }
  if (!pin) return
  const same = await Promise.all(others.map((u) => (u.pinHash ? verifySecret(pin, u.pinHash) : false)))
  if (same.includes(true)) throw conflict('pin_taken', 'Choose another PIN')
}

/**
 * How far back somebody may look is decided by an owner: whoever is held to a limit must not lift it, for themselves
 * or for an account they make.
 */
function reportDaysFor(ctx: Ctx, input: UserInput, before: User | null): UserInput {
  if (ctx.actor.kind === 'system' || ctx.can('identity.manage_company')) return input
  const own = (ctx.actor.data.reportDays as number | null | undefined) ?? null
  const kept = before ? before.reportDays : own
  // A new account takes the limit of whoever makes it; leaving the field out changes nothing.
  if (input.reportDays === undefined) return before ? input : { ...input, reportDays: own }
  if (input.reportDays !== kept && (before || input.reportDays !== null)) {
    throw invalid('owner_only', 'Only an owner can change an owner')
  }
  return { ...input, reportDays: kept }
}

export async function createUser(ctx: Ctx, asked: UserInput): Promise<User> {
  const input = reportDaysFor(ctx, asked, null)
  await check(ctx, input)
  await assertTellApart(ctx, input, null)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('identity.appUser')
    .values({ id, companyId: ctx.companyId, ...columns(input), ...(await secrets(ctx, input)) })
    .execute()
  await saveRoles(ctx, id, input)
  await ctx.audit('identity.user_created', {
    entity: 'user',
    entityId: id,
    details: { name: input.name, roles: input.roles },
  })
  await ctx.live('identity', { id, branchId: null })
  return getUser(ctx, id)
}

export async function updateUser(ctx: Ctx, id: string, asked: UserInput): Promise<User> {
  await check(ctx, asked)
  const before = await getUser(ctx, id)
  const input = reportDaysFor(ctx, asked, before)
  const wasOwner = before.roles.some((r) => r.builtinRole === 'owner')
  if (wasOwner && !ctx.can('identity.manage_company'))
    throw invalid('owner_only', 'Only an owner can change an owner')
  await requireWithin(ctx, before.roles)
  const staysOwner =
    input.status === 'active' && input.roles.some((r) => r.builtinRole === 'owner' && !r.branchId)
  if (wasOwner && !staysOwner) {
    const others = await ctx.tx
      .selectFrom('identity.userRole as r')
      .innerJoin('identity.appUser as u', 'u.id', 'r.userId')
      .select('u.id')
      .where('r.builtinRole', '=', 'owner')
      .where('r.branchId', 'is', null)
      .where('u.status', '=', 'active')
      .where('u.id', '<>', id)
      .executeTakeFirst()
    if (!others) throw conflict('last_owner', 'At least one active owner is needed')
  }
  await assertTellApart(ctx, input, before)
  await ctx.tx
    .updateTable('identity.appUser')
    .set({ ...columns(input), ...(await secrets(ctx, input)) })
    .where('id', '=', id)
    .execute()
  await saveRoles(ctx, id, input)
  if (input.password && id !== ctx.actor.id) await endSessions(ctx, id)
  // A new PIN starts afresh: the wrong tries were at the old one.
  if (input.pin) await clearFailures(ctx.services.side, `pin:${id}`)
  if (input.status === 'disabled' || input.password || input.pin) {
    await ctx.tx
      .updateTable('platform.session')
      .set({ revokedAt: ctx.now.toISOString() })
      .where('subjectId', '=', id)
      .where('id', 'is distinct from', ctx.actor.sessionId)
      .execute()
  }
  await ctx.audit('identity.user_updated', {
    entity: 'user',
    entityId: id,
    details: {
      name: input.name,
      roles: input.roles,
      status: input.status,
      newPassword: !!input.password,
      newPin: !!input.pin,
    },
  })
  await ctx.live('identity', { id, branchId: null })
  return getUser(ctx, id)
}

/**
 * Somebody who can do more than the person asking stays out of their reach: whoever could give them a card or reset
 * their sign-in could then act as them.
 */
export async function requireMayTakeOver(ctx: Ctx, userId: string): Promise<User> {
  const person = await getUser(ctx, userId)
  if (person.roles.some((r) => r.builtinRole === 'owner') && !ctx.can('identity.manage_company')) {
    throw invalid('owner_only', 'Only an owner can change an owner')
  }
  await requireWithin(ctx, person.roles)
  return person
}

export async function listRoles(ctx: Ctx) {
  return ctx.tx
    .selectFrom('identity.role')
    .select(['id', 'name', 'permissions'])
    .where('deletedAt', 'is', null)
    .orderBy('name')
    .execute()
}

export async function saveRole(ctx: Ctx, id: string, input: z.output<typeof RoleInput>) {
  // A role can be given in any branch, so its rights must be held in every branch, both before and after the change.
  const before = await ctx.tx
    .selectFrom('identity.role')
    .select('permissions')
    .where('id', '=', id)
    .executeTakeFirst()
  const missing = [...input.permissions, ...(before?.permissions ?? [])].filter(
    (p) => !holds(ctx, p as Permission, null),
  )
  if (missing.length)
    throw invalid('role_too_strong', 'You can only give permissions you hold yourself', { missing })
  const row = await ctx.tx
    .insertInto('identity.role')
    .values({ id, companyId: ctx.companyId, ...input })
    .onConflict((c) => c.column('id').doUpdateSet(input))
    .returning(['id', 'name', 'permissions'])
    .executeTakeFirstOrThrow()
  await ctx.audit('identity.role_saved', { entity: 'role', entityId: id, details: { ...input } })
  return row
}

/** The first owner of the company: the person to write to about the account. */
export async function ownerOf(
  ctx: Ctx,
): Promise<{ name: string; email: string | null; phone: string | null; language: string } | null> {
  const owner = await ctx.tx
    .selectFrom('identity.appUser as u')
    .innerJoin('identity.userRole as r', 'r.userId', 'u.id')
    .select(['u.name', 'u.email', 'u.phone', 'u.language'])
    .where('r.builtinRole', '=', 'owner')
    .where('u.deletedAt', 'is', null)
    .orderBy('u.createdAt')
    .limit(1)
    .executeTakeFirst()
  return owner ?? null
}

/** Sets how the first owner signs in, for a company made on somebody's behalf. */
export async function setOwnerSignIn(ctx: Ctx, input: { email: string; password: string }): Promise<void> {
  const owner = await ctx.tx
    .selectFrom('identity.userRole')
    .select('userId')
    .where('builtinRole', '=', 'owner')
    .orderBy('createdAt')
    .limit(1)
    .executeTakeFirstOrThrow()
  await ctx.tx
    .updateTable('identity.appUser')
    .set({
      email: input.email,
      passwordHash: await hashSecret(input.password, ctx.services.config.scryptCost),
    })
    .where('id', '=', owner.userId)
    .execute()
  await ctx.audit('identity.user_updated', { entity: 'user', entityId: owner.userId })
}

/** Whether somebody else who still works here may do this in the branch. For work that wants a second person. */
export async function anotherMay(ctx: Ctx, permission: Permission, userId: string): Promise<boolean> {
  const others = await ctx.tx
    .selectFrom('identity.appUser')
    .select('id')
    .where('status', '=', 'active')
    .where('deletedAt', 'is', null)
    .where('id', '!=', userId)
    .execute()
  for (const { id } of others) {
    const held = await permissionsOfUser(ctx.tx, id)
    if (held.everywhere.has(permission) || held.byBranch.get(ctx.branch)?.has(permission)) return true
  }
  return false
}
