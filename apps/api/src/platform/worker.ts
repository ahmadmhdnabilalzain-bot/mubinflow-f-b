import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from './actor.ts'
import { Ctx } from './context.ts'
import { withSystem } from './db.ts'
import { runAs } from './http.ts'
import type { EventHandler, Schedule } from './module.ts'
import { followsCloud, isInCharge } from './responsibility.ts'
import type { Services } from './services.ts'

const MAX_ATTEMPTS = 12
/** Deliveries running side by side. Each takes one database connection while it works. */
const DELIVERIES_AT_ONCE = 3

/** Delivers events to handlers and runs scheduled jobs. Safe to run on several servers at once. */
export class Worker {
  readonly #services: Services
  readonly #handlers: Map<string, EventHandler>
  readonly #schedules: Schedule[]
  #running = false
  readonly #sleepers = new Set<() => void>()
  #loops: Promise<void>[] = []
  #unsubscribe: (() => void) | null = null

  constructor(services: Services, handlers: EventHandler[], schedules: Schedule[]) {
    this.#services = services
    this.#handlers = new Map(handlers.map((h) => [h.name, h]))
    if (this.#handlers.size !== handlers.length) throw new Error('Two event handlers share a name')
    if (new Set(schedules.map((s) => s.name)).size !== schedules.length)
      throw new Error('Two schedules share a name')
    this.#schedules = schedules
  }

  start(): void {
    this.#running = true
    this.#unsubscribe = this.#services.live.onEvents(() => this.#wake())
    this.#loops = [
      ...Array.from({ length: DELIVERIES_AT_ONCE }, () => this.#eventLoop()),
      this.#scheduleLoop(),
    ]
  }

  async stop(): Promise<void> {
    this.#running = false
    this.#unsubscribe?.()
    this.#wake()
    await Promise.all(this.#loops)
  }

  /** One delivery after the other, each loop for itself: a slow handler holds up nobody else's. */
  async #eventLoop(): Promise<void> {
    while (this.#running) {
      try {
        if ((await this.deliverNext()) !== 'idle') continue
      } catch (error) {
        this.#services.log.error({ err: error }, 'Event delivery stopped for a moment')
      }
      if (!this.#running) return
      await this.#sleep(2_000)
    }
  }

  #wake(): void {
    for (const wake of this.#sleepers) wake()
  }

  async #scheduleLoop(): Promise<void> {
    let last = 0
    while (this.#running) {
      if (Date.now() - last >= 30_000) {
        last = Date.now()
        try {
          await this.runDueSchedules()
        } catch (error) {
          this.#services.log.error({ err: error }, 'Scheduled jobs stopped for a moment')
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }

  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.#sleepers.delete(done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      this.#sleepers.add(done)
    })
  }

  /** Delivers one waiting event. The handler's work and the "done" mark commit together, so it takes effect once. */
  async deliverNext(): Promise<'idle' | 'done' | 'failed'> {
    const now = this.#services.clock.now()
    let current: { id: string; handler: string; attempts: number } | null = null
    try {
      return await withSystem(this.#services.db, async (tx) => {
        const row = await tx
          .selectFrom('platform.eventDelivery as d')
          .innerJoin('platform.event as e', 'e.id', 'd.eventId')
          .select([
            'd.id',
            'd.handler',
            'd.attempts',
            'e.id as eventId',
            'e.companyId',
            'e.branchId',
            'e.payload',
            'e.occurredAt',
          ])
          .where('d.status', '=', 'pending')
          .where('d.nextAttemptAt', '<=', now.toISOString())
          // The same order as by the event's id, and the one the index has.
          .orderBy('d.eventId')
          .limit(1)
          .forUpdate('d')
          .skipLocked()
          .executeTakeFirst()
        if (!row) return 'idle'
        current = row
        const handler = this.#handlers.get(row.handler)
        if (!handler) throw new Error(`No handler called ${row.handler}`)
        await sql`select set_config('app.system', '', true), set_config('app.company_id', ${row.companyId}, true)`.execute(
          tx,
        )
        const ctx = new Ctx({
          tx,
          companyId: row.companyId,
          branchId: row.branchId,
          actor: SYSTEM_ACTOR,
          now,
          services: this.#services,
        })
        await handler.run(ctx, row.payload as never, { id: row.eventId, occurredAt: row.occurredAt })
        await tx
          .updateTable('platform.eventDelivery')
          .set({ status: 'done' })
          .where('id', '=', row.id)
          .execute()
        return 'done'
      })
    } catch (error) {
      const failed = current as { id: string; handler: string; attempts: number } | null
      if (!failed) throw error
      const attempts = failed.attempts + 1
      const dead = attempts >= MAX_ATTEMPTS
      this.#services.log.error(
        { err: error, handler: failed.handler, attempts, dead },
        'Event handler failed',
      )
      await withSystem(this.#services.db, (tx) =>
        tx
          .updateTable('platform.eventDelivery')
          .set({
            attempts,
            status: dead ? 'dead' : 'pending',
            lastError: (error as Error).stack ?? String(error),
            nextAttemptAt: new Date(now.getTime() + Math.min(2 ** attempts, 3_600) * 1_000).toISOString(),
          })
          .where('id', '=', failed.id)
          .execute(),
      )
      return 'failed'
    }
  }

  /** Which companies and branches this server works for. A connected venue server leaves company-wide work to the cloud. */
  async #responsibilities(): Promise<{ companyId: string; branches: string[]; runsCompanyWork: boolean }[]> {
    const { db } = this.#services
    const linked = await followsCloud(this.#services)
    return withSystem(db, async (tx) => {
      const companies = await tx
        .selectFrom('identity.company')
        .select('id')
        .where('status', 'in', ['trial', 'active'])
        .execute()
      const branches = await tx
        .selectFrom('identity.branch')
        .select(['id', 'companyId', 'runMode', 'nodeId'])
        .where('deletedAt', 'is', null)
        .where('status', '<>', 'closed')
        .execute()
      return companies.map(({ id }) => ({
        companyId: id,
        branches: branches
          .filter((b) => b.companyId === id && isInCharge(b, this.#services, linked))
          .map((b) => b.id),
        runsCompanyWork: !linked,
      }))
    })
  }

  /** Runs every schedule whose period has not run yet. */
  async runDueSchedules(): Promise<void> {
    const now = this.#services.clock.now()
    const due = this.#schedules
      .map((schedule) => ({ schedule, period: duePeriod(schedule.every, now) }))
      .filter((d): d is { schedule: Schedule; period: string } => d.period !== null)
    if (due.length === 0) return
    for (const { companyId, branches, runsCompanyWork } of await this.#responsibilities()) {
      const planned = due.flatMap(
        ({ schedule, period }): { schedule: Schedule; period: string; branchId: string | null }[] => {
          if (schedule.each === 'branch') {
            return branches.map((branchId) => ({ schedule, period: `${period}/${branchId}`, branchId }))
          }
          return schedule.each === 'server' || runsCompanyWork ? [{ schedule, period, branchId: null }] : []
        },
      )
      // One look tells which already ran, which is nearly all of them: claiming each would be a transaction apiece.
      const ran = planned.length
        ? await runAs(this.#services, { companyId, branchId: null, actor: SYSTEM_ACTOR }, (ctx) =>
            ctx.tx
              .selectFrom('platform.jobRun')
              .select(['job', 'period'])
              .where(
                'period',
                'in',
                planned.map((job) => job.period),
              )
              .execute(),
          )
        : []
      const done = new Set(ran.map((r) => `${r.job} ${r.period}`))
      const jobs = planned.filter((job) => !done.has(`${job.schedule.name} ${job.period}`))
      for (const { schedule, period, branchId } of jobs) {
        const as = { companyId, branchId, actor: SYSTEM_ACTOR }
        const claimed = await runAs(this.#services, as, (ctx) =>
          ctx.tx
            .insertInto('platform.jobRun')
            .values({ companyId, job: schedule.name, period })
            .onConflict((c) => c.columns(['companyId', 'job', 'period']).doNothing())
            .returning('id')
            .executeTakeFirst(),
        )
        if (!claimed) continue
        const finish = (status: 'done' | 'failed', error: string | null) =>
          runAs(this.#services, as, (ctx) =>
            ctx.tx
              .updateTable('platform.jobRun')
              .set({ status, error })
              .where('id', '=', claimed.id)
              .execute(),
          )
        try {
          await runAs(this.#services, as, (ctx) => schedule.run(ctx))
          await finish('done', null)
        } catch (error) {
          this.#services.log.error({ err: error, job: schedule.name, companyId }, 'Scheduled job failed')
          await finish('failed', String(error))
        }
      }
    }
  }
}

export function duePeriod(every: Schedule['every'], now: Date): string | null {
  const local = new Date(now.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString()
  if ('day' in every) return local.slice(11, 16) >= every.day ? local.slice(0, 10) : null
  if ('hour' in every) return local.slice(0, 13)
  return `m${every.minutes}:${Math.floor(now.getTime() / (every.minutes * 60_000))}`
}
