import { identityApi } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import type { App } from '../app.ts'
import { deliverOutbox } from '../modules/inbox/index.ts'
import { type Actor, SYSTEM_ACTOR } from '../platform/actor.ts'
import type { Ctx } from '../platform/context.ts'
import { runAs } from '../platform/http.ts'
import { Client } from '../platform/local-client.ts'
import type { Clock } from '../platform/services.ts'

export const DEMO_LOGIN = { email: 'demo@example.com', password: 'demo password' }

/** Stands wherever the story is. */
export class StoryClock implements Clock {
  #now = new Date()
  now = () => new Date(this.#now)
  moveTo(moment: Date): void {
    this.#now = moment
  }
}

/** A moment on a day in the UAE. Hours may run past 24: '25:30' is half past one at night. */
export function at(day: string, time: string): Date {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return new Date(Date.parse(`${day}T00:00:00Z`) + (hours * 60 + minutes - UAE_OFFSET_MINUTES) * 60_000)
}

export const minutesAfter = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000)

/** The same story every time, so a picture taken today can be compared with one from last week. */
export class Dice {
  #state: number
  constructor(seed: number) {
    this.#state = seed
  }
  /** From 0 up to, but not including, 1. */
  next(): number {
    this.#state = (this.#state * 1_103_515_245 + 12_345) % 2_147_483_648
    return this.#state / 2_147_483_648
  }
  between(from: number, to: number): number {
    return from + Math.floor(this.next() * (to - from + 1))
  }
  chance(share: number): boolean {
    return this.next() < share
  }
  pick<T>(from: readonly T[]): T {
    const found = from[Math.floor(this.next() * from.length)]
    if (found === undefined) throw new Error('Nothing to pick from')
    return found
  }
  weighted<T extends { weight: number }>(from: readonly T[]): T {
    let left = this.next() * from.reduce((sum, each) => sum + each.weight, 0)
    for (const each of from) {
      left -= each.weight
      if (left < 0) return each
    }
    return this.pick(from)
  }
}

/** The demo venue while it is being built, seen by its owner. */
export class DemoVenue {
  readonly app: App
  readonly clock: StoryClock
  readonly dice = new Dice(20_270_101)
  readonly owner: Client
  readonly companyId: string
  readonly branchId: string
  readonly brandId: string
  #signedInAt: Date

  private constructor(
    app: App,
    clock: StoryClock,
    owner: Client,
    ids: { companyId: string; brandId: string },
  ) {
    this.app = app
    this.clock = clock
    this.owner = owner
    this.companyId = ids.companyId
    this.brandId = ids.brandId
    this.branchId = owner.branchId ?? ''
    this.#signedInAt = clock.now()
  }

  static async open(app: App, clock: StoryClock): Promise<DemoVenue> {
    const { token } = await new Client(app).call(identityApi.signUp, {
      body: {
        companyName: 'Palm Kitchen',
        ownerName: 'Huda',
        ...DEMO_LOGIN,
        branch: {
          name: 'Marina',
          nameAr: 'المارينا',
          emirate: 'DXB',
          area: 'Dubai Marina',
          address: 'Marina Walk, Dubai',
          addressAr: 'ممشى المارينا، دبي',
          venueTypes: ['restaurant', 'lounge'],
          shishaLicensed: true,
          seats: 76,
        },
      },
    })
    const me = await new Client(app, { token }).call(identityApi.me)
    const [branch, brand] = [me.branches[0], me.brands[0]]
    if (!branch || !brand) throw new Error('The demo company has no branch')
    const owner = new Client(app, { token, branchId: branch.id, companyId: me.company.id })
    await owner.call(identityApi.updateCompany, {
      body: {
        name: 'Palm Kitchen',
        legalName: 'Palm Kitchen Restaurants LLC',
        legalNameAr: 'بالم كيتشن للمطاعم ذ.م.م',
        trn: '100000000000003',
        language: 'en',
      },
    })
    return new DemoVenue(app, clock, owner, { companyId: me.company.id, brandId: brand.id })
  }

  /** Works directly on the venue's data, for steps that have no screen yet. */
  as<T>(who: { userId: string; name: string } | null, work: (ctx: Ctx) => Promise<T>): Promise<T> {
    const actor: Actor = who
      ? { ...SYSTEM_ACTOR, kind: 'user', id: who.userId, name: who.name }
      : SYSTEM_ACTOR
    return runAs(this.app.services, { companyId: this.companyId, branchId: this.branchId, actor }, work)
  }

  /** Tells every part of the system what was done so far. */
  async deliver(): Promise<void> {
    // Three at a time, as the server's own worker does.
    for (;;) {
      const results = await Promise.all([1, 2, 3].map(() => this.app.worker.deliverNext()))
      if (results.includes('failed')) {
        throw new Error('An event could not be handled. Run again with MF_LOG_LEVEL=error')
      }
      if (results.every((r) => r === 'idle')) return
    }
  }

  /** Runs the jobs that are due, with everything that follows from them. */
  async settle(): Promise<void> {
    await this.app.worker.runDueSchedules()
    await this.deliver()
    // The messages all that queued leave now.
    await deliverOutbox(this.app.services)
    // A sign-in lasts 30 days, the story longer.
    if (this.clock.now().getTime() - this.#signedInAt.getTime() > 20 * 86_400_000) {
      const login = await new Client(this.app).call(identityApi.login, { body: DEMO_LOGIN })
      if (login.next !== 'done') throw new Error('The demo owner could not sign in again')
      this.owner.token = login.token
      this.#signedInAt = this.clock.now()
    }
  }
}
