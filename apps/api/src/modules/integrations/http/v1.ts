import { type ApiScope, type Endpoint, type Permission, publicV1 } from '@mubinflow/contracts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Actor } from '../../../platform/actor.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import * as run from '../application/public.ts'
import { apiDescription } from '../domain/description.ts'

/** What a key's scope lets its requests do inside the system, in its branch and nowhere else. */
const GRANTS: Record<ApiScope, Permission[]> = {
  'menu.read': ['catalog.view_menu'],
  'menu.write': ['catalog.mark_sold_out'],
  'orders.read': [],
  'orders.write': ['ordering.take_orders'],
  'invoices.read': [],
  'payments.read': [],
  'stock.read': ['stock.view'],
  'guests.read': ['guests.find'],
}

export const PER_KEY = { max: 120, timeWindow: 60_000 }
const PER_ADDRESS = { max: 1_200, timeWindow: 60_000 }

const refused = () => new AppError(401, 'api_key_refused', 'This key does not work')

export const bearer = (request: FastifyRequest) =>
  /^Bearer (mfk_[A-Za-z0-9_-]{10,100})$/.exec(request.headers.authorization ?? '')?.[1]

export async function keyOf(services: Services, request: FastifyRequest) {
  const token = bearer(request)
  if (!token) throw refused()
  const now = services.clock.now().toISOString()
  const key = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('integrations.apiKey as k')
      .innerJoin('identity.company as c', 'c.id', 'k.companyId')
      .innerJoin('identity.branch as b', 'b.id', 'k.branchId')
      .select([
        'k.id',
        'k.companyId',
        'k.branchId',
        'k.name',
        'k.scopes',
        'k.sandbox',
        'k.expiresAt',
        'k.madeById',
        'b.closingHour',
        'b.runMode',
      ])
      .where('k.keyHash', '=', hashToken(token))
      .where('k.revokedAt', 'is', null)
      .where((eb) => eb.or([eb('k.expiresAt', 'is', null), eb('k.expiresAt', '>', now)]))
      .where('b.deletedAt', 'is', null)
      .where('c.status', '<>', 'closed')
      .executeTakeFirst(),
  )
  if (!key) throw refused()
  return key
}

export type Found = Awaited<ReturnType<typeof keyOf>>

export function actorOf(key: Found): Actor {
  return {
    kind: 'device',
    id: key.id,
    name: `API: ${key.name}`,
    sessionId: null,
    deviceId: null,
    homeBranchId: key.branchId,
    everywhere: new Set(),
    byBranch: new Map([[key.branchId, new Set(key.scopes.flatMap((s) => GRANTS[s as ApiScope] ?? []))]]),
    data: { apiKey: key.id },
  }
}

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {})
  if (result.success) return result.data
  throw new AppError(422, 'invalid_input', 'Some fields need attention', {
    issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  })
}

const Params = z.object({ id: z.uuid().toLowerCase() })

/** The parts of a request a call reads, so that the assistant address can make one up from a tool's arguments. */
export interface Asked {
  params?: unknown
  query?: unknown
  body?: unknown
}

type Handlers = {
  [K in keyof typeof publicV1]: (
    ctx: Parameters<typeof run.menu>[0],
    key: run.Key,
    request: Asked,
  ) => Promise<unknown>
}

const id = (request: Asked) => read(Params, request.params).id

const HANDLERS: Handlers = {
  key: (ctx, key) => run.keyInfo(ctx, key),
  menu: (ctx) => run.menu(ctx),
  setAvailability: (ctx, key, request) =>
    run.availability(ctx, key, id(request), read(publicV1.setAvailability.body, request.body).available),
  orders: (ctx, key, request) => run.orders(ctx, key, read(publicV1.orders.query, request.query)),
  order: (ctx, key, request) => run.order(ctx, key, id(request)),
  createOrder: (ctx, key, request) =>
    run.createOrder(ctx, key, read(publicV1.createOrder.body, request.body)),
  invoices: (ctx, key, request) => run.invoices(ctx, key, read(publicV1.invoices.query, request.query)),
  payments: (ctx, key, request) => run.payments(ctx, key, read(publicV1.payments.query, request.query)),
  stock: (ctx, key) => run.stock(ctx, key),
  guests: (ctx, key, request) => run.guests(ctx, key, read(publicV1.guests.query, request.query).search),
}

/** One call of the public API, whoever brought it: written in the log, checked and answered. */
export async function serve(
  services: Services,
  key: Found,
  name: keyof typeof publicV1,
  asked: Asked,
  actor: Actor,
  call: string,
): Promise<unknown> {
  const route = publicV1[name]
  const who = { companyId: key.companyId, branchId: key.branchId, actor }
  // Written down first and on its own, so that a call that is refused or fails is on record too.
  await logCall(services, who, key, call)
  if (route.scope && !key.scopes.includes(route.scope)) {
    throw new AppError(403, 'scope_missing', `This key may not do this. It needs ${route.scope}`)
  }
  if (await followsCloud(services)) {
    throw new AppError(409, 'cloud_only', 'The API is answered by the cloud.')
  }
  // Work for a venue with its own server is done there: the cloud only shows its copy.
  if (route.method !== 'GET' && key.runMode === 'venue') {
    throw new AppError(409, 'branch_elsewhere', 'This branch works on its own server')
  }
  await services.entitlement?.({
    endpoint: { method: route.method, path: `/integrations${route.path}` } as Endpoint,
    companyId: key.companyId,
    closingHour: key.closingHour,
  })
  return runAs(services, who, async (ctx) =>
    (route.response as z.ZodType).parse(await HANDLERS[name](ctx, key, asked)),
  )
}

export function logCall(
  services: Services,
  who: { companyId: string; branchId: string; actor: Actor },
  key: Found,
  call: string,
) {
  return runAs(services, who, async (ctx) => {
    await ctx.audit('integrations.api_called', { entity: 'api_key', entityId: key.id, details: { call } })
    await ctx.tx
      .updateTable('integrations.apiKey')
      .set({ lastUsedAt: ctx.now.toISOString() })
      .where('id', '=', key.id)
      .execute()
  })
}

export function publicApiRoutes(api: FastifyInstance, services: Services): void {
  // Wrong keys are all different, so they are also counted by where they come from.
  const ceiling = api.createRateLimit({
    ...PER_ADDRESS,
    allowList: [],
    keyGenerator: (request: FastifyRequest) => `api ${request.ip}`,
  })
  const limited = async (request: FastifyRequest) => {
    const counted = await ceiling(request)
    if (!counted.isAllowed && counted.isExceeded) {
      throw new AppError(429, 'too_many_requests', 'Too many requests. Wait a moment.')
    }
  }

  api.get('/v1/openapi.json', { onRequest: limited }, async () => apiDescription(services.config.publicUrl))

  for (const [name, route] of Object.entries(publicV1)) {
    api.route({
      method: route.method,
      url: route.path,
      onRequest: limited,
      config: {
        rateLimit: {
          ...PER_KEY,
          allowList: [],
          keyGenerator: (request: FastifyRequest) => hashToken(bearer(request) ?? request.ip),
        },
      },
      handler: async (request) => {
        const key = await keyOf(services, request)
        const call = `${route.method} ${route.path}`
        return serve(services, key, name as keyof typeof publicV1, request, actorOf(key), call)
      },
    })
  }
}
