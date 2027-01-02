import type { BodyOf, Endpoint, ParamsOf, Permission, QueryOf, ResponseInput } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { type Actor, CLOSED_TO_SUPPORT, can, heldEverywhere, isSupport, reachesBranch } from './actor.ts'
import { actionHash } from './approval-action.ts'
import { Ctx } from './context.ts'
import { hashToken } from './crypto.ts'
import { type Database, json, type Tx, withCompany, withSystem } from './db.ts'
import { AppError, allBranchesNeeded, forbidden, invalid, notFound, unauthenticated } from './errors.ts'
import { limitHistory } from './history-limit.ts'
import { relayedSession } from './relay.ts'
import { followsCloud } from './responsibility.ts'
import type { Services } from './services.ts'
import { readSession, type SessionKind, tokenFrom } from './session.ts'
import { sharing } from './share.ts'

export interface RequestInput<E> {
  params: ParamsOf<E>
  query: QueryOf<E>
  body: BodyOf<E>
}

/** What handlers of public endpoints get: nobody is signed in and no company is known yet. */
export interface PublicCtx {
  services: Services
  now: Date
  request: FastifyRequest
  reply: FastifyReply
}

type AnyEndpoint = Endpoint<z.ZodType, z.ZodType, z.ZodType, z.ZodType>

export interface Implement {
  <E extends AnyEndpoint>(
    endpoint: E,
    handler: (
      ctx: Ctx,
      input: RequestInput<E>,
      http: { request: FastifyRequest; reply: FastifyReply },
    ) => Promise<ResponseInput<E>>,
    options?: {
      /**
       * For a read whose answer depends on the branch and the query only, never on who asks: those who ask at the
       * same moment share it (share.ts). The permission is still checked for each of them.
       */
      sharedAnswer?: boolean
    },
  ): void
  /** For endpoints with access 'public' or 'operator'. */
  public: <E extends AnyEndpoint>(
    endpoint: E,
    handler: (ctx: PublicCtx, input: RequestInput<E>, actor: Actor | null) => Promise<ResponseInput<E>>,
  ) => void
}

const KIND: Record<string, SessionKind> = { guest: 'guest', device: 'device', operator: 'operator' }

function parse(schema: z.ZodType | undefined, value: unknown, where: string): unknown {
  if (!schema) return undefined
  const result = schema.safeParse(value ?? {})
  if (result.success) return result.data
  throw new AppError(422, 'invalid_input', 'Some fields need attention', {
    where,
    issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  })
}

function parseInput<E extends AnyEndpoint>(endpoint: E, request: FastifyRequest): RequestInput<E> {
  return {
    params: parse(endpoint.params, request.params, 'params'),
    query: parse(endpoint.query, request.query, 'query'),
    body: parse(endpoint.body, request.body, 'body'),
  } as RequestInput<E>
}

/** Who is asking, for routes that do not go through a contract (uploads, live updates). */
export async function identify(
  services: Services,
  request: FastifyRequest,
  kinds: SessionKind[] = ['user'],
): Promise<{ actor: Actor; companyId: string } | null> {
  for (const kind of kinds) {
    const session = await readSession(services.db, request, kind, services.clock.now())
    if (!session?.companyId) continue
    const { actor, companyId } = session
    if (isSupport(actor)) await supportMay(services, request, actor, companyId)
    return { actor, companyId }
  }
  return null
}

/** What screens ask all the time and shows nothing of the business, so the list of what support saw stays readable. */
const NOT_NOTED = ['/api/identity/me', '/api/identity/notifications', '/api/operator/account', '/api/live']

/** Support only reads, apart from one question, and every request is written down first. Signing out is theirs to do. */
async function supportMay(services: Services, request: FastifyRequest, actor: Actor, companyId: string) {
  const path = request.url.split('?')[0] ?? ''
  if (request.routeOptions.url === '/api/identity/logout') return
  // One thing support may send: a question to the venue, which does nothing until somebody there says yes.
  const asks = request.method === 'POST' && request.routeOptions.url === '/api/upkeep/help'
  if (request.method !== 'GET' && !asks) {
    throw new AppError(403, 'support_read_only', 'Support can look, and cannot change anything')
  }
  // By the route that matched, not by what was typed: the server reads "%69ncidents" as "incidents".
  if (CLOSED_TO_SUPPORT.includes((request.routeOptions.url ?? '').slice('/api'.length)))
    throw forbidden('support')
  if (!NOT_NOTED.includes(path))
    await services.supportLog?.({ companyId, actor, path: path.slice('/api'.length) })
}

async function useApproval(
  tx: Tx,
  request: FastifyRequest,
  permission: Permission,
  branchId: string | null,
  now: Date,
) {
  const token = request.headers['x-approval']
  if (typeof token !== 'string') return null
  const approval = await tx
    .updateTable('identity.approval')
    .set({ usedAt: now.toISOString() })
    .where('tokenHash', '=', hashToken(token))
    .where('permission', '=', permission)
    .where('usedAt', 'is', null)
    .where('expiresAt', '>', now.toISOString())
    // In the branch it was given for, and no other: one with no branch is for work of the whole company.
    .where('branchId', 'is not distinct from', branchId)
    // A yes given from a phone is for the request the manager was shown. A PIN typed at this screen names none.
    .where((eb) =>
      eb.or([
        eb('actionHash', 'is', null),
        eb(
          'actionHash',
          '=',
          actionHash(request.method, (request.url.split('?')[0] ?? '').slice('/api'.length), request.body),
        ),
      ]),
    )
    .returning('approverId')
    .executeTakeFirst()
  return approval?.approverId ?? null
}

async function branchFor(services: Services, companyId: string, actor: Actor, request: FastifyRequest) {
  const header = request.headers['x-branch-id']
  const id = actor.homeBranchId ?? (typeof header === 'string' ? header.toLowerCase() : null)
  if (!id || !z.uuid().safeParse(id).success) throw invalid('branch_required', 'Choose a branch first')
  const branch = await withCompany(services.db, companyId, (tx) =>
    tx
      .selectFrom('identity.branch')
      .select(['id', 'companyId', 'runMode', 'nodeId', 'closingHour'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),
  )
  if (!branch || !reachesBranch(actor, id)) throw notFound('Branch')
  return branch
}

async function gateBranch(services: Services, endpoint: AnyEndpoint, branchId: string) {
  const branch = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('identity.branch')
      .select(['companyId', 'closingHour'])
      .where('id', '=', branchId)
      .executeTakeFirst(),
  )
  if (branch) await services.entitlement?.({ endpoint, ...branch })
}

const perAddress = ({ max, minutes }: { max: number; minutes: number }) => ({
  max,
  timeWindow: minutes * 60_000,
  allowList: [],
  keyGenerator: (request: FastifyRequest) =>
    `${request.ip} ${(request.params as { branchId?: string }).branchId?.toLowerCase() ?? ''}`,
})

/**
 * Signed-in guests are counted by their session, not their address: a whole restaurant can share one. A request the
 * cloud passed to a venue server carries the session with it.
 */
const perGuest = (limit: { max: number; minutes: number }) => ({
  ...perAddress(limit),
  // By exactly the token that signs the request in, or somebody could pick a new key for every request. Hashed, so
  // that no token stays in the limiter's memory.
  keyGenerator: (request: FastifyRequest) => {
    const relayed = relayedSession(request, 'guest')
    if (relayed) return relayed.id
    const token = tokenFrom(request, 'guest')
    return token ? hashToken(token) : request.ip
  },
})

export function createImplement(
  app: FastifyInstance,
  services: Services,
  registry: AnyEndpoint[],
): Implement {
  const send = (endpoint: AnyEndpoint, value: unknown) => endpoint.response.parse(value)
  const share = sharing()

  const implement = (<E extends AnyEndpoint>(
    endpoint: E,
    handler: (
      ctx: Ctx,
      input: RequestInput<E>,
      http: { request: FastifyRequest; reply: FastifyReply },
    ) => Promise<unknown>,
    options: { sharedAnswer?: boolean } = {},
  ) => {
    registry.push(endpoint)
    const kind = KIND[endpoint.access] ?? 'user'
    const permission = ['session', 'guest', 'device', 'operator', 'public'].includes(endpoint.access)
      ? null
      : (endpoint.access as Permission)
    // A guest is counted by session, and a made-up session is a new one. So the address has a ceiling too, high enough
    // for a full restaurant on one Wi-Fi. Counted by hand: the plugin runs only one of its own limits on a request.
    const ceiling =
      endpoint.limit && kind === 'guest'
        ? app.createRateLimit({
            ...perAddress({ max: endpoint.limit.max * 30, minutes: endpoint.limit.minutes }),
            keyGenerator: (request: FastifyRequest) => `ceiling ${endpoint.path} ${request.ip}`,
          })
        : null
    app.route({
      method: endpoint.method,
      url: endpoint.path,
      ...(endpoint.limit
        ? { config: { rateLimit: (kind === 'guest' ? perGuest : perAddress)(endpoint.limit) } }
        : {}),
      ...(ceiling
        ? {
            onRequest: async (request: FastifyRequest) => {
              const counted = await ceiling(request)
              if (!counted.isAllowed && counted.isExceeded) {
                throw new AppError(429, 'too_many_requests', 'Too many requests. Wait a moment.')
              }
            },
          }
        : {}),
      handler: async (request, reply) => {
        const now = services.clock.now()
        const session = await readSession(services.db, request, kind, now)
        if (!session?.companyId) throw unauthenticated()
        const { actor, companyId } = session
        if (isSupport(actor)) await supportMay(services, request, actor, companyId)
        if (endpoint.only === 'cloud' && (await followsCloud(services))) {
          throw new AppError(409, 'cloud_only', 'This is done in the cloud.')
        }
        const branch =
          endpoint.scope === 'branch' ? await branchFor(services, companyId, actor, request) : null
        await services.entitlement?.({ endpoint, companyId, closingHour: branch?.closingHour ?? null })
        // Support reads the cloud's copy: its grant is not known to a venue's own server.
        if (
          branch &&
          !isSupport(actor) &&
          (await services.gate?.({ endpoint, branch, actor, request, reply }))
        )
          return reply
        // Before the input is looked at: somebody who may not do this learns nothing about what it takes.
        if (permission && actor.data.twoStepDue) {
          throw new AppError(403, 'two_step_required', 'Set up two-step sign-in first')
        }
        if (permission && !endpoint.approval && !can(actor, permission, branch?.id))
          throw forbidden(permission)
        const days = actor.data.reportDays
        if (typeof days === 'number') {
          // A day can also stand in the address, and the paper of a day is asked for in the body.
          const today = localDate(services.clock.now())
          limitHistory(new Set(), (request.params ?? {}) as Record<string, unknown>, days, today)
          if (endpoint.path === '/payments/report-print') {
            limitHistory(new Set(), (request.body ?? {}) as Record<string, unknown>, days, today)
          }
        }
        if (typeof days === 'number' && endpoint.method === 'GET' && endpoint.query) {
          const shape = (endpoint.query as { shape?: Record<string, unknown> }).shape ?? {}
          request.query = limitHistory(
            new Set(Object.keys(shape)),
            request.query as Record<string, unknown>,
            days,
            localDate(services.clock.now()),
          )
        }
        const input = parseInput(endpoint, request)
        const key = request.headers['idempotency-key']
        const repeatable =
          endpoint.method !== 'GET' && !endpoint.secret && typeof key === 'string' && key.length <= 100

        const answer = () =>
          withCompany(services.db, companyId, async (tx) => {
            let approvedBy: string | null = null
            if (permission && !can(actor, permission, branch?.id)) {
              if (endpoint.approval)
                approvedBy = await useApproval(tx, request, permission, branch?.id ?? null, now)
              if (!approvedBy) throw forbidden(permission)
            }
            if (permission && endpoint.wholeCompany && !(await heldEverywhere(tx, actor, permission))) {
              throw allBranchesNeeded(permission)
            }
            if (repeatable) {
              // Claiming the key first makes a second copy of the same request wait, then get the first answer.
              const claimed = await tx
                .insertInto('platform.idempotency')
                .values({ companyId, key, route: `${endpoint.method} ${endpoint.path}`, status: 0 })
                .onConflict((c) => c.columns(['companyId', 'key']).doNothing())
                .returning('id')
                .executeTakeFirst()
              if (!claimed) {
                const before = await tx
                  .selectFrom('platform.idempotency')
                  .select(['route', 'response'])
                  .where('key', '=', key)
                  .executeTakeFirstOrThrow()
                if (before.route !== `${endpoint.method} ${endpoint.path}`) {
                  throw invalid('key_reused', 'This request key was already used for something else')
                }
                return before.response
              }
            }
            const ctx = new Ctx({
              tx,
              companyId,
              branchId: branch?.id ?? null,
              actor,
              now,
              services,
              approvedBy,
              right: permission,
              redeem: endpoint.approval
                ? (wanted) => useApproval(tx, request, wanted, branch?.id ?? null, now)
                : null,
            })
            const response = send(endpoint, await handler(ctx, input, { request, reply }))
            if (repeatable) {
              await tx
                .updateTable('platform.idempotency')
                .set({ status: 200, response: json(response) })
                .where('key', '=', key)
                .execute()
            }
            return response
          })
        // Somebody who may not do this is answered on their own, with the refusal or the manager's approval.
        if (!options.sharedAnswer || (permission && !can(actor, permission, branch?.id))) return answer()
        return share(`${companyId} ${branch?.id} ${endpoint.path} ${JSON.stringify(input)}`, answer)
      },
    })
  }) as Implement

  implement.public = (endpoint, handler) => {
    registry.push(endpoint)
    app.route({
      method: endpoint.method,
      url: endpoint.path,
      ...(endpoint.limit ? { config: { rateLimit: perAddress(endpoint.limit) } } : {}),
      handler: async (request, reply) => {
        const now = services.clock.now()
        let actor: Actor | null = null
        if (endpoint.access === 'operator') {
          const session = await readSession(services.db, request, 'operator', now)
          if (!session) throw unauthenticated()
          actor = session.actor
        }
        const input = parseInput(endpoint, request)
        const { branchId } = (input.params ?? {}) as { branchId?: string }
        // A page for the guests of one branch, such as online booking, follows that company's plan too.
        if (branchId && services.entitlement) await gateBranch(services, endpoint, branchId)
        return send(endpoint, await handler({ services, now, request, reply }, input, actor))
      },
    })
  }
  return implement
}

/** Runs a use case for a company outside a request, for example right after sign-up. */
export function runAs<T>(
  services: Services,
  who: { companyId: string; branchId?: string | null; actor: Actor },
  work: (ctx: Ctx) => Promise<T>,
  /** services.side when the caller already holds a connection. */
  pool: Database = services.db,
): Promise<T> {
  return withCompany(pool, who.companyId, (tx) =>
    work(
      new Ctx({
        tx,
        companyId: who.companyId,
        branchId: who.branchId ?? null,
        actor: who.actor,
        now: services.clock.now(),
        services,
      }),
    ),
  )
}

export { withSystem }

/** OpenAPI description built from the contracts. */
export function openApi(registry: AnyEndpoint[], serverUrl: string) {
  const schema = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' })
  const paths: Record<string, Record<string, unknown>> = {}
  for (const e of registry) {
    const url = e.path.replace(/:(\w+)/g, '{$1}')
    const shape = (s: z.ZodType | undefined, where: string) =>
      Object.entries((s ? (schema(s).properties ?? {}) : {}) as Record<string, unknown>).map(
        ([name, value]) => ({
          name,
          in: where,
          required: where === 'path',
          schema: value,
        }),
      )
    paths[url] = {
      ...paths[url],
      [e.method.toLowerCase()]: {
        summary: e.summary,
        tags: [e.path.split('/')[1]],
        'x-access': e.access,
        parameters: [...shape(e.params, 'path'), ...shape(e.query, 'query')],
        ...(e.body ? { requestBody: { content: { 'application/json': { schema: schema(e.body) } } } } : {}),
        responses: {
          200: { description: 'OK', content: { 'application/json': { schema: schema(e.response) } } },
        },
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'MubinFlow F&B API', version: '0.1.0' },
    servers: [{ url: serverUrl }],
    paths,
  }
}
