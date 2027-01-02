import { type BuiltinRole, PERMISSION_KEYS, type Permission, permissionsOf } from '@mubinflow/contracts'
import type { FastifyReply, FastifyRequest } from 'fastify'
import {
  type Actor,
  CARD_GIVES,
  HIDDEN_FROM_SUPPORT,
  PASSWORD_ONLY,
  runsTheOffice,
  TWO_STEP_SETTING,
} from './actor.ts'
import { hashToken, newToken } from './crypto.ts'
import { type Database, json, type Tx, withSystem } from './db.ts'
import { relayedSession } from './relay.ts'

export const SESSION_COOKIE = 'mf_session'
export const DEVICE_COOKIE = 'mf_device'

export type SessionKind = 'user' | 'guest' | 'device' | 'operator'

export interface NewSession {
  id: string
  companyId: string | null
  kind: SessionKind
  subjectId: string
  deviceId?: string | null
  data?: Record<string, unknown>
  expiresAt: Date
}

export async function createSession(tx: Tx, input: NewSession): Promise<string> {
  const token = newToken()
  // A person's sessions can all be ended at once by moving their number on.
  const epoch =
    input.kind === 'user'
      ? await tx
          .selectFrom('identity.appUser')
          .select('sessionEpoch')
          .where('id', '=', input.subjectId)
          .executeTakeFirst()
      : undefined
  await tx
    .insertInto('platform.session')
    .values({
      id: input.id,
      companyId: input.companyId,
      kind: input.kind,
      subjectId: input.subjectId,
      deviceId: input.deviceId ?? null,
      tokenHash: hashToken(token),
      data: json({ ...input.data, ...(epoch ? { epoch: epoch.sessionEpoch } : {}) }),
      expiresAt: input.expiresAt.toISOString(),
    })
    .execute()
  return token
}

/** Guests, till staff and the office share one site, so each kind has its own cookie. */
export function cookieFor(kind: SessionKind): string {
  return kind === 'device' ? DEVICE_COOKIE : kind === 'user' ? SESSION_COOKIE : `mf_${kind}`
}

export function setSessionCookie(
  reply: FastifyReply,
  kind: SessionKind,
  token: string,
  expires: Date,
  secure: boolean,
) {
  reply.setCookie(cookieFor(kind), token, { path: '/', httpOnly: true, sameSite: 'lax', secure, expires })
}

export interface SessionInfo {
  companyId: string | null
  actor: Actor
  expiresAt: string
}

/** The token that signs a request in as this kind, from wherever it is read. */
export function tokenFrom(request: FastifyRequest, kind: SessionKind): string | undefined {
  if (kind === 'device') {
    const header = request.headers['x-device-token']
    if (typeof header === 'string') return header
  } else {
    const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]
    if (bearer) return bearer
  }
  return request.cookies[cookieFor(kind)]
}

/** Finds who sent this request. Null when there is no valid session of that kind. */
export async function readSession(
  db: Database,
  request: FastifyRequest,
  kind: SessionKind,
  now: Date,
): Promise<SessionInfo | null> {
  const relayed = relayedSession(request, kind)
  if (relayed) {
    const actor = await withSystem(db, (tx) => loadActor(tx, relayed, now))
    return actor && { companyId: relayed.companyId, actor, expiresAt: now.toISOString() }
  }
  const token = tokenFrom(request, kind)
  if (!token) return null
  return withSystem(db, async (tx) => {
    const session = await tx
      .selectFrom('platform.session')
      .selectAll()
      .where('tokenHash', '=', hashToken(token))
      .where('kind', '=', kind)
      .where('revokedAt', 'is', null)
      .where('expiresAt', '>', now.toISOString())
      .executeTakeFirst()
    if (!session) return null
    const actor = await loadActor(tx, { ...session, data: session.data as Record<string, unknown> }, now)
    return actor && { companyId: session.companyId, actor, expiresAt: session.expiresAt }
  })
}

interface StoredSession {
  id: string
  companyId: string | null
  kind: SessionKind
  subjectId: string
  deviceId: string | null
  data: Record<string, unknown>
}

/** A support session holds only as long as the company's grant does, so ending it there ends it here. */
async function loadSupport(tx: Tx, session: StoredSession, base: Omit<Actor, 'kind' | 'name'>, now: Date) {
  const grant = await tx
    .selectFrom('operator.supportGrant')
    .select('id')
    .where('id', '=', session.data.support as string)
    .where('companyId', '=', session.companyId)
    .where('endedAt', 'is', null)
    .where('expiresAt', '>', now.toISOString())
    .executeTakeFirst()
  const staff = await tx
    .selectFrom('operator.staff')
    .select('name')
    .where('id', '=', session.subjectId)
    .where('disabledAt', 'is', null)
    .executeTakeFirst()
  if (!grant || !staff) return null
  const everywhere = new Set(PERMISSION_KEYS.filter((p) => !HIDDEN_FROM_SUPPORT.includes(p)))
  return { ...base, kind: 'operator' as const, name: `MubinFlow support: ${staff.name}`, everywhere }
}

async function loadActor(tx: Tx, session: StoredSession, now: Date): Promise<Actor | null> {
  const base = {
    id: session.subjectId,
    sessionId: session.id,
    deviceId: session.deviceId,
    homeBranchId: null,
    everywhere: new Set<Permission>(),
    byBranch: new Map<string, Set<Permission>>(),
    data: session.data,
  }
  if (session.kind === 'guest') {
    return { ...base, kind: 'guest', name: 'Guest', homeBranchId: (session.data.branchId as string) ?? null }
  }
  if (session.kind === 'user' && typeof session.data.support === 'string') {
    return loadSupport(tx, session, base, now)
  }
  if (session.kind === 'operator') {
    const operator = await tx
      .selectFrom('operator.staff')
      .select(['name', 'role', 'resellerId'])
      .where('id', '=', session.subjectId)
      .where('disabledAt', 'is', null)
      .executeTakeFirst()
    return operator
      ? {
          ...base,
          kind: 'operator',
          name: operator.name,
          data: { ...session.data, staffRole: operator.role, resellerId: operator.resellerId },
        }
      : null
  }

  const deviceId = session.kind === 'device' ? session.subjectId : session.deviceId
  const device = deviceId
    ? await tx
        .selectFrom('identity.device')
        .select(['name', 'branchId'])
        .where('id', '=', deviceId)
        .where('revokedAt', 'is', null)
        .executeTakeFirst()
    : undefined
  if (deviceId && !device) return null
  if (session.kind === 'device') {
    return {
      ...base,
      kind: 'device',
      name: device?.name ?? '',
      deviceId,
      homeBranchId: device?.branchId ?? null,
    }
  }

  const user = await tx
    .selectFrom('identity.appUser as u')
    .innerJoin('identity.company as c', 'c.id', 'u.companyId')
    .select(['u.name', 'u.sessionEpoch', 'u.totpSecret', 'u.companyId', 'u.reportDays', 'c.status'])
    .where('u.id', '=', session.subjectId)
    .where('u.status', '=', 'active')
    .where('u.deletedAt', 'is', null)
    .executeTakeFirst()
  if (!user || user.status === 'closed') return null
  if (Number(session.data.epoch ?? 0) < user.sessionEpoch) return null
  let granted = await permissionsOfUser(tx, session.subjectId)
  // A session with a device was opened with a PIN, or with a card, which gives less.
  if (deviceId) {
    const card = session.data.card === true
    const floor = (set: ReadonlySet<Permission>) =>
      new Set([...set].filter((p) => !PASSWORD_ONLY.has(p) && (!card || CARD_GIVES.has(p))))
    granted = {
      everywhere: floor(granted.everywhere),
      byBranch: new Map([...granted.byBranch].map(([id, set]) => [id, floor(set)])),
    }
  }
  // Whoever looks after the company is never shut out of its past.
  const limited = user.reportDays !== null && !granted.everywhere.has('identity.manage_company')
  const person = {
    ...base,
    data: limited ? { ...base.data, reportDays: user.reportDays } : base.data,
    kind: 'user' as const,
    name: user.name,
    homeBranchId: device?.branchId ?? null,
  }
  // Until it is set up, the session can do what any signed-in person can: enough to set it up.
  if (
    !deviceId &&
    !user.totpSecret &&
    runsTheOffice(granted) &&
    (await twoStepRequired(tx, user.companyId))
  ) {
    // Which branches are theirs stays, or the screens would have none to show, the one to set it up on included.
    const data = { ...person.data, twoStepDue: true, reachesAll: granted.everywhere.size > 0 }
    const byBranch = new Map([...granted.byBranch.keys()].map((id) => [id, new Set<Permission>()]))
    return { ...person, data, everywhere: new Set<Permission>(), byBranch }
  }
  return { ...person, ...granted }
}

async function twoStepRequired(tx: Tx, companyId: string): Promise<boolean> {
  const row = await tx
    .selectFrom('platform.setting')
    .select('value')
    .where('companyId', '=', companyId)
    .where('branchId', 'is', null)
    .where('key', '=', TWO_STEP_SETTING)
    .executeTakeFirst()
  return row?.value === true
}

/**
 * A person as they are now, for a channel they linked from their own account, such as WhatsApp. Null when they may no
 * longer sign in, or signed out everywhere since.
 */
export const actorOfUser = (
  tx: Tx,
  user: { userId: string; companyId: string; epoch: number },
  now: Date,
): Promise<Actor | null> =>
  loadActor(
    tx,
    {
      id: null,
      kind: 'user',
      subjectId: user.userId,
      companyId: user.companyId,
      deviceId: null,
      data: { epoch: user.epoch },
    } as unknown as StoredSession,
    now,
  )

/** What a person may do: in every branch, and in single branches. */
export async function permissionsOfUser(
  tx: Tx,
  userId: string,
): Promise<Pick<Actor, 'everywhere' | 'byBranch'>> {
  const everywhere = new Set<Permission>()
  const byBranch = new Map<string, Set<Permission>>()
  const roles = await tx
    .selectFrom('identity.userRole as ur')
    .leftJoin('identity.role as r', 'r.id', 'ur.roleId')
    .select(['ur.branchId', 'ur.builtinRole', 'r.permissions'])
    .where('ur.userId', '=', userId)
    .execute()
  for (const role of roles) {
    const granted = role.builtinRole
      ? permissionsOf(role.builtinRole as BuiltinRole)
      : (role.permissions ?? []).filter((p): p is Permission => (PERMISSION_KEYS as string[]).includes(p))
    const target = role.branchId ? (byBranch.get(role.branchId) ?? new Set<Permission>()) : everywhere
    for (const permission of granted) target.add(permission)
    if (role.branchId) byBranch.set(role.branchId, target)
  }
  return { everywhere, byBranch }
}
