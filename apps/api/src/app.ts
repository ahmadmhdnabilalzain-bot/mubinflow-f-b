import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import type { Endpoint } from '@mubinflow/contracts'
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify'
import { ZodError } from 'zod'
import { ownAddressPage } from './modules/ordering/index.ts'
import { frontDoor, previewPage } from './modules/publicpage/index.ts'
import { modules } from './modules.ts'
import { compressJson } from './platform/compress.ts'
import type { Config } from './platform/config.ts'
import { createDatabase, withSystem } from './platform/db.ts'
import { AppError } from './platform/errors.ts'
import { FileStore } from './platform/files.ts'
import { createImplement, openApi } from './platform/http.ts'
import { inlineScriptHashes } from './platform/inline-scripts.ts'
import { LiveHub } from './platform/live.ts'
import { safeUrl } from './platform/log-safe.ts'
import { noteError } from './platform/recent-errors.ts'
import { platformRoutes } from './platform/routes.ts'
import type { Clock, Services } from './platform/services.ts'
import { Worker } from './platform/worker.ts'

export interface App {
  http: FastifyInstance
  /** Every address the server answers under /api, for the test that tries each one. */
  routes: { method: string; url: string }[]
  services: Services
  worker: Worker
  /** Starts live updates, the event worker and module services. Tests that only need requests skip this. */
  startBackground(): Promise<void>
  close(): Promise<void>
}

const systemClock: Clock = { now: () => new Date() }

export async function buildApp(
  config: Config,
  options: { clock?: Clock; prepareStatements?: boolean } = {},
): Promise<App> {
  const http = Fastify({
    logger:
      config.logLevel === 'silent'
        ? false
        : {
            level: config.logLevel,
            // A database error repeats the values it was given, which can be a guest's name or number.
            redact: ['req.headers.authorization', 'req.headers.cookie', 'err.detail', 'err.where'],
            serializers: {
              req: (request: FastifyRequest) => ({
                method: request.method,
                url: safeUrl(request.url),
                remoteAddress: request.ip,
              }),
            },
          },
    trustProxy: (_address, hop) => hop < config.proxies,
    bodyLimit: 2 * 1024 * 1024,
    genReqId: () => crypto.randomUUID(),
  })
  const { db, pool } = createDatabase(config.databaseUrl, 20, { prepare: options.prepareStatements ?? false })
  const { db: side } = createDatabase(config.databaseUrl, 4)
  const handlers = modules.flatMap((m) => m.handlers ?? [])
  const schedules = modules.flatMap((m) => m.schedules ?? [])
  const { id: nodeId } = await withSystem(db, (tx) =>
    tx.updateTable('platform.node').set({ kind: config.nodeKind }).returning('id').executeTakeFirstOrThrow(),
  )
  const services: Services = {
    config,
    db,
    pool,
    side,
    clock: options.clock ?? systemClock,
    log: http.log,
    files: new FileStore(config.dataDir),
    live: new LiveHub(config.databaseUrl),
    handlersFor: (event) => handlers.filter((h) => h.event === event).map((h) => h.name),
    gate: null,
    entitlement: null,
    newOrder: null,
    supportLog: null,
    guestUrl: () => config.publicUrl,
    nodeId,
  }

  await http.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...inlineScriptHashes(path.join(config.webDir ?? '', 'guest.html'))],
        imgSrc: ["'self'", 'data:', 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        // A PDF attachment is shown beside its form from a blob the screen makes itself.
        frameSrc: ["'self'", 'blob:'],
        // Venue servers are often opened by plain http on the local network.
        upgradeInsecureRequests: null,
      },
    },
    strictTransportSecurity: config.publicUrl.startsWith('https:'),
  })
  // A restaurant puts its booking page into its own website. Only that page: it holds no sign-in, so a frame around
  // it can steal nothing. A guest's private link and every other page refuse to be framed.
  const framable = /^\/book\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(\?|$)/i
  http.addHook('onSend', async (request, reply, payload) => {
    if (request.method === 'GET' && framable.test(request.url)) {
      const policy = reply.getHeader('content-security-policy')
      reply.header(
        'content-security-policy',
        String(policy).replace("frame-ancestors 'self'", 'frame-ancestors *'),
      )
      reply.removeHeader('x-frame-options')
    }
    return payload
  })
  await http.register(cookie)
  await http.register(rateLimit, { global: false, allowList: () => config.env === 'test' })
  await http.register(multipart)
  await http.register(websocket)

  http.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .code(error.status)
        .send({ error: { code: error.code, message: error.message, details: error.details } })
    }
    const db = error as { code?: string; constraint?: string; statusCode?: number; message: string }
    if (db.code === '23505') {
      return reply.code(409).send({
        error: {
          code: 'already_exists',
          message: 'This already exists',
          details: { constraint: db.constraint },
        },
      })
    }
    if (db.statusCode && db.statusCode < 500) {
      return reply.code(db.statusCode).send({
        error: { code: db.statusCode === 429 ? 'too_many_requests' : 'bad_request', message: db.message },
      })
    }
    noteError({
      at: services.clock.now().toISOString(),
      method: request.method,
      route: request.routeOptions.url ?? '',
      name: error instanceof Error ? error.name : 'Error',
      code: db.code ?? null,
    })
    request.log.error(
      { err: error },
      error instanceof ZodError ? 'Response does not match its contract' : 'Request failed',
    )
    const message = config.env === 'production' ? 'Something went wrong' : db.message
    return reply.code(500).send({ error: { code: 'unexpected', message } })
  })

  const registry: Endpoint[] = []
  const routes: App['routes'] = []
  http.addHook('onRoute', (route) => {
    if (!route.url.startsWith('/api/')) return
    for (const method of [route.method].flat()) {
      if (method !== 'HEAD') routes.push({ method, url: route.url })
    }
  })
  await http.register(
    async (api) => {
      compressJson(api)
      platformRoutes(api, services)
      const implement = createImplement(api, services, registry)
      for (const module of modules) {
        module.routes?.(implement)
        if (module.rawRoutes) await api.register(async (scope) => module.rawRoutes?.(scope, services))
      }
      api.get('/openapi.json', async () => openApi(registry, '/api'))
      api.setNotFoundHandler((_request, reply) =>
        reply.code(404).send({ error: { code: 'not_found', message: 'No such address' } }),
      )
    },
    { prefix: '/api' },
  )

  for (const module of modules) module.siteRoutes?.(http, services)

  // A restaurant's own web address opens its shop and booking page.
  http.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'GET') return
    const [path = ''] = request.url.split('?')
    const page =
      (await frontDoor(services, request.hostname, path)) ??
      (await ownAddressPage(services, request.hostname, path))
    if (page) return reply.redirect(page, 302)
  })

  if (config.webDir && existsSync(config.webDir)) {
    await http.register(fastifyStatic, {
      root: path.resolve(config.webDir),
      // The build leaves a gzipped copy beside each script and style sheet.
      preCompressed: true,
      setHeaders: (reply, file) => {
        const forever = file.includes(`${path.sep}assets${path.sep}`)
        reply.header('cache-control', forever ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
    // Guests get their own small app (apps/web/guest.html), everybody else the main one.
    const guestPages = /^\/(t|order|receipt|bill|pay)\/|^\/kiosk(\?|$)/
    // A venue's public page names the venue in its head, for link previews and search.
    const venuePage = /^\/v\/([a-z0-9-]{3,40})(\?|$)/
    const template = readFileSync(path.join(config.webDir, 'index.html'), 'utf8')
    http.setNotFoundHandler(async (request, reply) => {
      if (request.method !== 'GET') return reply.code(404).send()
      const slug = venuePage.exec(request.url)?.[1]
      const preview = slug ? await previewPage(services, slug, template) : null
      if (preview)
        return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(preview)
      return reply.sendFile(guestPages.test(request.url) ? 'guest.html' : 'index.html')
    })
  }

  // An extra process answers requests and delivers events. Scheduled and recurring work stays in the first one.
  const first = !config.primaryUrl
  const worker = new Worker(services, handlers, first ? schedules : [])
  const stops: (() => Promise<void>)[] = []
  return {
    http,
    routes,
    services,
    worker,
    async startBackground() {
      await services.live.start()
      worker.start()
      for (const module of first ? modules : []) {
        if (module.start) stops.push(await module.start(services))
      }
    },
    async close() {
      for (const stop of stops.reverse()) await stop()
      await worker.stop()
      await services.live.stop()
      await http.close()
      await side.destroy()
      await db.destroy()
    },
  }
}
