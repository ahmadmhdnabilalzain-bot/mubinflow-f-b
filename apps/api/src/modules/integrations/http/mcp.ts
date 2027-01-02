/**
 * A restaurant's own AI assistant, over the Model Context Protocol (streamable HTTP, answered as plain JSON). Its tools
 * are the calls of the public API and nothing else. It signs in with an API key, sees only what that key may do, and
 * never more than the person who made the key may do today. Tools that change something exist only for a key that was
 * given such a right, so a key for reading stays a key for reading. Every message is in the activity log.
 */
import { type ApiScope, type Permission, publicV1 } from '@mubinflow/contracts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { type Actor, can } from '../../../platform/actor.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { AppError } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { permissionsOfUser } from '../../../platform/session.ts'
import { listUsers } from '../../identity/index.ts'
import { actorOf, bearer, type Found, keyOf, logCall, PER_KEY, serve } from './v1.ts'

const PROTOCOL = '2025-06-18'

/** What the person behind the key must be allowed today for each right of the key. */
const NEEDS: Record<ApiScope, Permission> = {
  'menu.read': 'catalog.view_menu',
  'menu.write': 'catalog.mark_sold_out',
  'orders.read': 'ordering.view_history',
  'orders.write': 'ordering.take_orders',
  'invoices.read': 'tax.view',
  'payments.read': 'payments.view',
  'stock.read': 'stock.view',
  'guests.read': 'guests.find',
}

type Name = keyof typeof publicV1
const toolName = (name: Name) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** The key's rights that its maker still holds in its branch. None for somebody who can no longer sign in. */
async function rightsNow(services: Services, key: Found): Promise<Set<ApiScope>> {
  const maker = key.madeById
  if (!maker) return new Set()
  const who = { companyId: key.companyId, branchId: key.branchId, actor: actorOf(key) }
  return runAs(services, who, async (ctx) => {
    const [user] = await listUsers(ctx, maker)
    if (user?.status !== 'active') return new Set()
    const held = await permissionsOfUser(ctx.tx, maker)
    const person: Actor = { ...ctx.actor, kind: 'user', id: maker, ...held }
    return new Set((key.scopes as ApiScope[]).filter((scope) => can(person, NEEDS[scope], key.branchId)))
  })
}

const allowed = (rights: ReadonlySet<ApiScope>, name: Name) => {
  const { scope } = publicV1[name]
  return scope === null || rights.has(scope)
}

/** What a tool takes: the id in the address, what may be asked for, and what is sent, as one object. */
function inputSchema(name: Name): Record<string, unknown> {
  const route = publicV1[name] as { path: string; query?: z.ZodType; body?: z.ZodType }
  const parts = [route.query, route.body].filter((s) => s !== undefined)
  const schemas = parts.map(
    (s) => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, object>,
  )
  const properties = Object.assign({}, ...schemas.map((s) => s.properties))
  const required = schemas.flatMap((s) => (s.required as unknown as string[] | undefined) ?? [])
  if (route.path.includes(':id')) {
    properties.id = { type: 'string', format: 'uuid' }
    required.push('id')
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) }
}

const Message = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z
    .object({ name: z.string().optional(), arguments: z.record(z.string(), z.unknown()).optional() })
    .loose()
    .optional(),
})

const text = (value: unknown, isError = false) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
})

export function mcpRoutes(api: FastifyInstance, services: Services): void {
  api.get('/mcp', async (_request, reply) => reply.code(405).header('allow', 'POST').send())
  api.route({
    method: 'POST',
    url: '/mcp',
    config: {
      rateLimit: {
        ...PER_KEY,
        allowList: [],
        keyGenerator: (request: FastifyRequest) => hashToken(bearer(request) ?? request.ip),
      },
    },
    handler: async (request, reply) => {
      // A web page in somebody's browser must not be able to talk to this with their key.
      const origin = request.headers.origin
      if (origin && origin !== new URL(services.config.publicUrl).origin) {
        throw new AppError(403, 'origin_refused', 'This address is not for web pages')
      }
      const key = await keyOf(services, request)
      const parsed = Message.safeParse(request.body)
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Not a request' } })
      }
      const { id, method, params } = parsed.data
      // Notifications want no answer.
      if (id === undefined) return reply.code(202).send()
      const rights = await rightsNow(services, key)
      const named = (Object.keys(publicV1) as Name[]).find((n) => toolName(n) === params?.name)
      const who = { companyId: key.companyId, branchId: key.branchId, actor: actorOf(key) }
      const call = `mcp ${method}${named ? ` ${toolName(named)}` : ''}`
      const answer = (result: unknown) => ({ jsonrpc: '2.0', id, result })

      if (method === 'tools/call' && named) {
        if (!allowed(rights, named)) {
          await logCall(services, who, key, `${call} refused`)
          return answer(text('This key may not do this, or the person who made it may not any more', true))
        }
        const given = params?.arguments ?? {}
        // The key's rights as they stand are what the call runs with.
        const actor = { ...actorOf({ ...key, scopes: [...rights] }), name: `Assistant: ${key.name}` }
        const route = publicV1[named]
        const asked = {
          params: given,
          query: route.method === 'GET' ? given : {},
          body: route.method === 'GET' ? {} : given,
        }
        try {
          return answer(
            text(await serve(services, { ...key, scopes: [...rights] }, named, asked, actor, call)),
          )
        } catch (error) {
          if (!(error instanceof AppError)) throw error
          return answer(text(`${error.code}: ${error.message}`, true))
        }
      }

      await logCall(services, who, key, call)
      if (method === 'initialize') {
        return answer({
          protocolVersion: PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: { name: 'mubinflow', version: '1' },
        })
      }
      if (method === 'ping') return answer({})
      if (method === 'tools/list') {
        return answer({
          tools: (Object.keys(publicV1) as Name[])
            .filter((n) => allowed(rights, n))
            .map((n) => ({
              name: toolName(n),
              description: publicV1[n].summary,
              inputSchema: inputSchema(n),
              annotations: { readOnlyHint: publicV1[n].method === 'GET' },
            })),
        })
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Not something this server does' } }
    },
  })
}
