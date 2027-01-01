import type { Endpoint, EventName } from '@mubinflow/contracts'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type pg from 'pg'
import type { Config } from './config.ts'
import type { Database } from './db.ts'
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
 * On the cloud, work for a branch that runs its own server is passed to that server.
 * Returns true when it has answered the request.
 */
export type BranchRelay = (
  endpoint: Endpoint,
  branch: { id: string; companyId: string; nodeId: string | null },
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<boolean>

/** Long-lived parts of the server, shared by every request. */
export interface Services {
  config: Config
  db: Database
  pool: pg.Pool
  clock: Clock
  log: Logger
  files: FileStore
  live: LiveHub
  handlersFor(event: EventName): string[]
  relay: BranchRelay | null
}
