import type { Endpoint, EventName } from '@mubinflow/contracts'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type pg from 'pg'
import type { Actor } from './actor.ts'
import type { Config } from './config.ts'
import type { Database, Tx } from './db.ts'
import type { FileStore } from './files.ts'
import type { LiveHub } from './live.ts'

export interface Clock {
  now(): Date
}

export interface Logger {
  info(details: object | string, message?: string): void
  warn(details: object | string, message?: string): void
  error(details: object | string, message?: string): void
}

/**
 * Decides where a request about one branch is carried out, before anything else happens.
 * The cloud passes work for a branch with its own server to that server; a venue server refuses branches it is not in
 * charge of. Returns true when it has answered the request.
 */
export type BranchGate = (work: {
  endpoint: Endpoint
  branch: { id: string; companyId: string; runMode: 'cloud' | 'venue'; nodeId: string | null }
  actor: Actor
  request: FastifyRequest
  reply: FastifyReply
}) => Promise<boolean>

/**
 * Refuses what the company's account does not include or may not do right now, before a request is carried out.
 * Throws when refused. closingHour says when the company's business day turns: changes never apply mid service.
 */
export type EntitlementGate = (work: {
  endpoint: Endpoint
  companyId: string
  closingHour: number | null
}) => Promise<void>

/** Refuses a new order the account does not allow. Asked at the one place where ordering opens one. */
export type NewOrderGate = (work: {
  /** The transaction the order is opened in. */
  tx: Tx
  branchId: string
  closingHour: number
}) => Promise<void>

/** Writes down what support looked at, before it is shown. */
export type SupportLog = (work: { companyId: string; actor: Actor; path: string }) => Promise<void>

/** Long-lived parts of the server, shared by every request. */
export interface Services {
  config: Config
  /** This installation, as other servers of the same company know it. */
  nodeId: string
  db: Database
  pool: pg.Pool
  /**
   * A few connections of their own, for what must be read or written while a request already holds a transaction, such
   * as counting a wrong PIN. Asking the main pool for a second connection would hang the server once enough requests did
   * it at the same time. Nothing that holds a connection from here may ask for another one.
   */
  side: Database
  clock: Clock
  log: Logger
  files: FileStore
  live: LiveHub
  /** Who wants to hear of this. The table only matters for records that arrive from another server. */
  handlersFor(event: EventName, table?: string): string[]
  /** Set by the sync module. */
  gate: BranchGate | null
  /** Set by the operator module. */
  entitlement: EntitlementGate | null
  /** Set by the operator module. */
  newOrder: NewOrderGate | null
  /** Set by the operator module. */
  supportLog: SupportLog | null
  /**
   * The address printed on table cards and sent to guests. On a venue server that is the cloud, because guests cannot
   * open an address inside the venue from home. Set by the sync module.
   */
  guestUrl: () => string
}
