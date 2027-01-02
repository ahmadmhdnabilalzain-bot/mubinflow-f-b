import type { EventName, EventPayload } from '@mubinflow/contracts'
import type { FastifyInstance } from 'fastify'
import type { Ctx } from './context.ts'
import type { Implement } from './http.ts'
import type { Services } from './services.ts'

export interface EventHandler {
  /** Unique and permanent, for example "stock.deduct_on_sale". */
  name: string
  event: EventName
  /** Only for these tables: a handler nobody needs is not woken. */
  tables?: readonly string[]
  run: (ctx: Ctx, payload: never, event: { id: string; occurredAt: string }) => Promise<void>
}

/** Keeps the payload typed while handlers of different events sit in one list. */
export function on<N extends Exclude<EventName, 'sync.rows_arrived'>>(
  event: N,
  name: string,
  run: (ctx: Ctx, payload: EventPayload<N>, event: { id: string; occurredAt: string }) => Promise<void>,
): EventHandler {
  return { name, event, run }
}

/** For records of these tables that arrive from another server. Every batch that arrives asks, so name only what you use. */
export function onArrival(
  tables: readonly string[],
  name: string,
  run: (ctx: Ctx, payload: EventPayload<'sync.rows_arrived'>) => Promise<void>,
): EventHandler {
  return { name, event: 'sync.rows_arrived', tables, run }
}

export interface Schedule {
  name: string
  /** day: once a day after the given UAE time. hour: once an hour. minutes: every n minutes. */
  every: { day: string } | { hour: true } | { minutes: number }
  /**
   * company (default): once per company and period. With venue servers, only the cloud runs it.
   * branch: once per branch, on the server in charge of that branch. ctx.branch is set.
   * server: on every server, for its own upkeep.
   */
  each?: 'company' | 'branch' | 'server'
  run: (ctx: Ctx) => Promise<void>
}

export interface AppModule {
  name: string
  routes?: (implement: Implement) => void
  /** Only for what the contracts cannot describe: uploads, downloads, streams, webhooks. */
  rawRoutes?: (app: FastifyInstance, services: Services) => void
  /** Addresses outside /api, which search engines and chat apps ask for: a page's HTML, the sitemap. */
  siteRoutes?: (app: FastifyInstance, services: Services) => void
  handlers?: EventHandler[]
  schedules?: Schedule[]
  /** Starts anything that must run while the server runs. Returns how to stop it. */
  start?: (services: Services) => Promise<() => Promise<void>>
}
