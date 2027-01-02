import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type {
  BodyInput,
  BranchInput,
  Endpoint,
  QueryInput,
  ResponseOf,
  UserInput,
} from '@mubinflow/contracts'
import { identityApi } from '@mubinflow/contracts'
import pg from 'pg'
import { inject as provided } from 'vitest'
import { type App, buildApp } from '../src/app.ts'
import type { Actor } from '../src/platform/actor.ts'
import { SYSTEM_ACTOR } from '../src/platform/actor.ts'
import { loadConfig } from '../src/platform/config.ts'
import type { Ctx } from '../src/platform/context.ts'
import { withSystem } from '../src/platform/db.ts'
import { runAs } from '../src/platform/http.ts'
import { ADMIN_URL, APP_URL } from './connection.ts'

declare module 'vitest' {
  interface ProvidedContext {
    templateDb: string
  }
}

type AnyEndpoint = Endpoint

interface CallOptions<E> {
  params?: Record<string, string>
  query?: QueryInput<E>
  body?: BodyInput<E>
  branchId?: string
  approval?: string
  idempotencyKey?: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown
  constructor(status: number, code: string, message: string, details: unknown) {
    super(`${status} ${code}: ${message}`)
    this.status = status
    this.code = code
    this.details = details
  }
}

/** Someone talking to the API, with their own session. */
export class Client {
  readonly #app: App
  token: string | undefined
  deviceToken: string | undefined
  branchId: string | undefined
  readonly companyId: string | undefined

  constructor(
    app: App,
    init: { token?: string; deviceToken?: string; branchId?: string; companyId?: string } = {},
  ) {
    this.#app = app
    this.token = init.token
    this.deviceToken = init.deviceToken
    this.branchId = init.branchId
    this.companyId = init.companyId
  }

  async call<E extends AnyEndpoint>(endpoint: E, options: CallOptions<E> = {}): Promise<ResponseOf<E>> {
    let url = `/api${endpoint.path}`
    for (const [key, value] of Object.entries(options.params ?? {})) url = url.replace(`:${key}`, value)
    const branchId = options.branchId ?? this.branchId
    const response = await this.#app.http.inject({
      method: endpoint.method,
      url,
      ...(options.query ? { query: options.query as Record<string, string> } : {}),
      ...(options.body === undefined ? {} : { payload: options.body as object }),
      headers: {
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        ...(this.deviceToken ? { 'x-device-token': this.deviceToken } : {}),
        ...(branchId ? { 'x-branch-id': branchId } : {}),
        ...(options.approval ? { 'x-approval': options.approval } : {}),
        ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
      },
    })
    const body = response.body ? response.json() : undefined
    if (response.statusCode >= 400) {
      throw new ApiError(response.statusCode, body?.error?.code, body?.error?.message, body?.error?.details)
    }
    return body
  }
}

/** A clock tests can move. Starts on Friday 1 January 2027, 12:00 in Dubai. */
export class TestClock {
  #now = new Date('2027-01-01T08:00:00Z')
  now = () => new Date(this.#now)
  set(iso: string) {
    this.#now = new Date(iso)
  }
  advance(by: { days?: number; hours?: number; minutes?: number; seconds?: number }) {
    const seconds =
      (((by.days ?? 0) * 24 + (by.hours ?? 0)) * 60 + (by.minutes ?? 0)) * 60 + (by.seconds ?? 0)
    this.#now = new Date(this.#now.getTime() + seconds * 1_000)
  }
}

export interface TestCompany {
  companyId: string
  branchId: string
  owner: Client
}

export class TestApp {
  readonly app: App
  readonly clock: TestClock
  readonly #cleanup: () => Promise<void>
  #count = 0

  constructor(app: App, clock: TestClock, cleanup: () => Promise<void>) {
    this.app = app
    this.clock = clock
    this.#cleanup = cleanup
  }

  anonymous(): Client {
    return new Client(this.app)
  }

  /** Signs up a new company and returns its owner. */
  async company(branch: Partial<BranchInput> = {}): Promise<TestCompany> {
    this.#count += 1
    const anonymous = this.anonymous()
    const { token } = await anonymous.call(identityApi.signUp, {
      body: {
        companyName: `Company ${this.#count}`,
        ownerName: 'Owner',
        email: `owner${this.#count}@example.com`,
        password: 'correct horse battery',
        branch: { name: 'Main', emirate: 'DXB', venueTypes: ['restaurant'], ...branch },
      },
    })
    const me = await new Client(this.app, { token }).call(identityApi.me)
    const branchId = me.branches[0]?.id ?? ''
    const companyId = me.company.id
    return { companyId, branchId, owner: new Client(this.app, { token, branchId, companyId }) }
  }

  /** Adds a person with one built-in role and signs them in. */
  async person(
    company: TestCompany,
    role: NonNullable<UserInput['roles'][number]['builtinRole']>,
    options: { pin?: string; branchId?: string | null; name?: string } = {},
  ): Promise<Client & { userId: string }> {
    this.#count += 1
    const email = `${role}${this.#count}@example.com`
    const user = await company.owner.call(identityApi.createUser, {
      body: {
        name: options.name ?? `${role} ${this.#count}`,
        email,
        password: 'correct horse battery',
        ...(options.pin ? { pin: options.pin } : {}),
        roles: [{ branchId: options.branchId ?? null, builtinRole: role, roleId: null }],
      },
    })
    const login = await this.anonymous().call(identityApi.login, {
      body: { email, password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const client = new Client(this.app, {
      token: login.token,
      branchId: options.branchId ?? company.branchId,
      companyId: company.companyId,
    })
    return Object.assign(client, { userId: user.id })
  }

  /** Runs code directly against a company's data, for preparing or checking state. */
  as<T>(
    company: { companyId: string; branchId?: string },
    work: (ctx: Ctx) => Promise<T>,
    actor: Actor = SYSTEM_ACTOR,
  ) {
    return runAs(
      this.app.services,
      { companyId: company.companyId, branchId: company.branchId ?? null, actor },
      work,
    )
  }

  async #eventsUnderWay(): Promise<boolean> {
    const now = this.app.services.clock.now().toISOString()
    const row = await withSystem(this.app.services.db, (tx) =>
      tx
        .selectFrom('platform.eventDelivery')
        .select('id')
        .where('status', '=', 'pending')
        .where('nextAttemptAt', '<=', now)
        .limit(1)
        .executeTakeFirst(),
    )
    return row !== undefined
  }

  /** Delivers all waiting events. Fails the test if a handler fails. */
  async drainEvents(): Promise<void> {
    for (let i = 0; i < 10_000; i++) {
      const result = await this.app.worker.deliverNext()
      if (result === 'idle') {
        if (!(await this.#eventsUnderWay())) return
        // The server's own worker holds the last one. Idle only means there is none left to take.
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      if (result === 'failed') {
        const { rows } = await this.app.services.pool
          .query<{ last_error: string }>(
            "begin; select set_config('app.system','on',true); select last_error from platform.event_delivery where last_error is not null order by updated_at desc limit 1; commit",
          )
          .then((r) => (Array.isArray(r) ? (r[2] as { rows: { last_error: string }[] }) : r))
        throw new Error(`Event handler failed: ${rows[0]?.last_error ?? 'unknown'}`)
      }
    }
    throw new Error('Events never settled: a handler probably emits its own event')
  }

  async close(): Promise<void> {
    await this.app.close()
    await this.#cleanup()
  }
}

/** A full server on its own database. Call close() in afterAll. */
export async function createTestApp(
  options: { nodeKind?: 'cloud' | 'venue'; publicUrl?: string } = {},
): Promise<TestApp> {
  const name = `mf_test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Client({ connectionString: ADMIN_URL('postgres') })
  await admin.connect()
  await admin.query('select pg_advisory_lock(727003)')
  await admin.query(`create database ${name} template ${provided('templateDb')}`)
  await admin.end()
  if (options.nodeKind === 'venue') {
    // Copies of one template would otherwise all be the same server.
    const own = new pg.Client({ connectionString: ADMIN_URL(name) })
    await own.connect()
    await own.query('update platform.node set id = gen_random_uuid()')
    await own.end()
  }
  const dataDir = mkdtempSync(path.join(tmpdir(), 'mf-test-'))
  const clock = new TestClock()
  const app = await buildApp(
    loadConfig({
      NODE_ENV: 'test',
      MF_DATABASE_URL: APP_URL(name),
      MF_ADMIN_DATABASE_URL: ADMIN_URL(name),
      MF_DATA_DIR: dataDir,
      MF_NODE_KIND: options.nodeKind ?? 'cloud',
      MF_LOG_LEVEL: process.env.MF_TEST_LOG ?? 'silent',
      MF_SCRYPT_COST: '1024',
      MF_PUBLIC_URL: options.publicUrl,
      // Every server has its own secret.
      MF_SECRET_KEY: randomBytes(32).toString('hex'),
    }),
    { clock },
  )
  await app.http.ready()
  return new TestApp(app, clock, async () => {
    const client = new pg.Client({ connectionString: ADMIN_URL('postgres') })
    await client.connect()
    // A closed pool still needs a moment to hang up. Cutting those connections would look like a crash. One that stays
    // open longer was forgotten, and then the forced drop makes the test run fail.
    for (let i = 0; i < 100; i++) {
      const { rows } = await client.query('select 1 from pg_stat_activity where datname = $1 limit 1', [name])
      if (rows.length === 0) break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    await client.query(`drop database if exists ${name} with (force)`)
    await client.end()
    rmSync(dataDir, { recursive: true, force: true })
  })
}
