import { type CashMovementKind, identityApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import type { Crew } from './crew.ts'
import type { Moment } from './service.ts'
import type { DemoPerson } from './team.ts'
import { at, type DemoVenue } from './venue.ts'

const DRAWER = 'Till 1'
const FLOAT_FILS = 50_000

/**
 * The money of the day: the cashier's shift from opening to the blind count, cash taken to the safe and the bank,
 * and the card payouts that arrive two days later.
 */
export class Tills {
  readonly #venue: DemoVenue
  readonly #crew: Crew
  readonly #cashier: DemoPerson
  #shiftId: string | null = null
  /** What went into the safe and has not been taken to the bank. */
  #inSafe = 0
  #floated = false

  constructor(venue: DemoVenue, crew: Crew) {
    this.#venue = venue
    this.#crew = crew
    this.#cashier = crew.pick('cashier')
  }

  plan(day: string): Moment[] {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    return [
      { when: at(day, '10:30'), happens: () => this.#cardPayout(day) },
      ...(weekday === 1 ? [{ when: at(day, '10:45'), happens: () => this.#toTheBank(day) }] : []),
      { when: at(day, '11:30'), happens: () => this.#open(day) },
      { when: at(day, '18:05'), happens: () => this.#payForIce() },
      { when: at(day, '21:40'), happens: () => this.#dropToSafe() },
      { when: at(day, '27:00'), happens: () => this.#close() },
    ]
  }

  /** Cash goes into the cashier's drawer; a card is taken at the table by whoever serves it. */
  async takeMoney(
    checkId: string,
    amountFils: number,
    method: 'cash' | 'card',
    tipFils: number,
    person: DemoPerson,
  ): Promise<void> {
    const params = { id: checkId }
    const paymentId = newId()
    if (method === 'cash') {
      const cashier = await this.#crew.signIn(this.#cashier)
      await cashier.call(paymentsApi.pay, { params, body: { paymentId, method, amountFils } })
      return
    }
    const client = await this.#crew.signIn(person)
    await client.call(paymentsApi.startCard, { params, body: { paymentId, amountFils, tipFils } })
    await client.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
  }

  async #open(day: string): Promise<void> {
    // The first float comes out of the safe, which the owners filled from the bank.
    if (!this.#floated) await this.#transfer(day, 'bank', 'cash_safe', FLOAT_FILS)
    this.#floated = true
    const cashier = await this.#crew.signIn(this.#cashier)
    const shift = await cashier.call(paymentsApi.openShift, {
      body: { drawer: DRAWER, floatFils: FLOAT_FILS },
    })
    this.#shiftId = shift.id
  }

  async #move(kind: Exclude<CashMovementKind, 'float'>, amountFils: number, reason: string): Promise<void> {
    const cashier = await this.#crew.signIn(this.#cashier)
    const { approvalToken } = await cashier.call(identityApi.approve, {
      body: {
        pin: this.#crew.pick('manager').pin,
        permission: 'payments.drawer',
        branchId: this.#venue.branchId,
      },
    })
    await cashier.call(paymentsApi.drawer, {
      body: { kind, amountFils, reason },
      approval: approvalToken,
    })
  }

  async #payForIce(): Promise<void> {
    const { dice } = this.#venue
    if (dice.chance(0.2)) await this.#move('pay_out', dice.between(30, 80) * 100, 'Ice from the shop')
  }

  async #expected(shiftId: string): Promise<number> {
    const report = await this.#venue.owner.call(paymentsApi.shiftReport, { params: { id: shiftId } })
    return report.cash.expectedFils
  }

  async #dropToSafe(): Promise<void> {
    if (!this.#shiftId) return
    const spare = Math.floor(((await this.#expected(this.#shiftId)) - FLOAT_FILS) / 10_000) * 10_000
    if (spare < 100_000) return
    await this.#move('safe_drop', spare, 'Too much in the drawer')
    this.#inSafe += spare
  }

  /** The drawer is counted blind. Now and then it is a little out. */
  async #close(): Promise<void> {
    const id = this.#shiftId
    if (!id) return
    this.#shiftId = null
    const { dice } = this.#venue
    const off = dice.chance(0.15) ? dice.between(-120, 60) * 25 : 0
    const counted = Math.max(0, (await this.#expected(id)) + off)
    const cashier = await this.#crew.signIn(this.#cashier)
    await cashier.call(paymentsApi.countShift, {
      params: { id },
      body: {
        notes: [
          { fils: 10_000, count: Math.floor(counted / 10_000) },
          { fils: 1, count: counted % 10_000 },
        ],
      },
    })
    const toSafeFils = Math.max(0, counted - FLOAT_FILS)
    await cashier.call(paymentsApi.closeShift, {
      params: { id },
      body: { toSafeFils, ...(off ? { reason: 'Change given wrongly, most likely' } : {}) },
    })
    this.#inSafe += toSafeFils
  }

  async #toTheBank(day: string): Promise<void> {
    if (this.#inSafe === 0) return
    await this.#transfer(day, 'cash_safe', 'bank', this.#inSafe)
    this.#inSafe = 0
  }

  async #transfer(day: string, from: string, to: string, amountFils: number): Promise<void> {
    const accounts = await this.#venue.owner.call(ledgerApi.accounts)
    const account = (key: string) => accounts.find((a) => a.key === key)?.id ?? ''
    await this.#venue.owner.call(ledgerApi.transfer, {
      body: {
        date: day,
        fromAccountId: account(from),
        toAccountId: account(to),
        amountFils,
        branchId: this.#venue.branchId,
      },
    })
  }

  async #cardPayout(day: string): Promise<void> {
    const { owner } = this.#venue
    const rows = await owner.call(paymentsApi.unsettled, {
      query: { method: 'card', until: addDays(day, -2) },
    })
    const gross = rows.reduce(
      (sum, r) => sum + (r.kind === 'refund' ? -1 : 1) * (r.amountFils + r.tipFils),
      0,
    )
    if (gross <= 0) return
    const feeFils = Math.round(gross * 0.019)
    const feeVatFils = Math.round(feeFils * 0.05)
    await owner.call(paymentsApi.recordSettlement, {
      params: { id: newId() },
      body: {
        method: 'card',
        provider: 'Creek Bank cards',
        date: day,
        feeFils,
        feeVatFils,
        netFils: gross - feeFils - feeVatFils,
        paymentIds: rows.map((r) => r.id),
      },
    })
  }
}
