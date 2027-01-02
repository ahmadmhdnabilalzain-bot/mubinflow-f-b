import {
  type Endpoint,
  nightlifeApi,
  orderingApi,
  paymentsApi,
  ticketsApi,
  ticketsPublicApi,
  valetApi,
  valetPublicApi,
} from '@mubinflow/contracts'
import { expect } from 'vitest'
import type { TestApp } from '../harness.ts'
import { idChecked } from '../id-checked.ts'
import type { Tally } from '../money-day/day.ts'
import type { Random } from '../money-day/random.ts'
import { payOnline } from '../payments-fixture.ts'
import type { Club } from './venue.ts'

/**
 * A busy night through the real endpoints, with a notebook kept beside the door, the bar and the till. Answers get
 * lost on the way: the screen then sends the same again, and it must count once.
 */

const DAY = '2027-01-01'
const FLOAT = 50_000

interface Bill {
  orderId: string
  kind: 'tab' | 'table'
  tabId?: string | undefined
  table?: string | undefined
  wristband?: string | undefined
  card: boolean
  /** The party has a table's minimum: it takes no other booking with it. */
  held?: boolean | undefined
  /** What is left of the deposit paid for its table. */
  deposit?: { id: string; left: number } | undefined
}

/** A table booked for later, whose party has not sat down. */
interface Reserved {
  promoter: string | undefined
  deposit: { id: string; left: number } | undefined
}

interface Entry {
  id: string
  places: number
  arrived: number
  promoter?: string | undefined
  paysCover: boolean
  code?: string
}

export interface Notebook extends Tally {
  admitted: number
  inside: number
  refused: number
  /** People inside by wristband, and what each band came in with. */
  bands: Map<string, { first: number; inside: number; entry?: Entry | undefined }>
  entries: Entry[]
  waived: Set<string>
  compFils: number
  bottlesDelivered: number
  capturedFils: number
  /** Whose guests spent on which bill, in the order the night report traces them. */
  traced: {
    bookings: Map<string, string>
    covers: Map<string, string>
    tabs: Map<string, string>
    credit: Map<string, string>
  }
  came: Map<string, number>
  orders: Set<string>
}

export async function playNight(
  t: TestApp,
  club: Club,
  rng: Random,
  actions: number,
  log: string[],
): Promise<Notebook> {
  const { company, menu, eventId } = club
  const till = company.owner
  const guest = t.anonymous()
  const book: Notebook = {
    bought: { netFils: 0, vatFils: 0 },
    payrollTipsFils: 0,
    noPayroll: true,
    cards: [],
    shifts: [],
    money: [],
    log,
    admitted: 0,
    inside: 0,
    refused: 0,
    bands: new Map(),
    entries: [],
    waived: new Set(),
    compFils: 0,
    bottlesDelivered: 0,
    capturedFils: 0,
    traced: { bookings: new Map(), covers: new Map(), tabs: new Map(), credit: new Map() },
    came: new Map(),
    orders: new Set(),
  }
  const bills: Bill[] = []
  const doorChecks: { checkId: string; entry?: Entry | undefined }[] = []
  const reserved = new Map<string, Reserved>()
  const cars: { id: string; url: string; state: 'parked' | 'asked' | 'ready' }[] = []
  let cash = FLOAT
  let bands = 0
  let holds = 0

  const note = (text: string) => book.log.push(`${t.clock.now().toISOString().slice(5, 16)} ${text}`)
  const record = (method: string, amountFils: number, tipFils = 0) => {
    book.money.push({ day: DAY, method, amountFils, tipFils, refund: false })
    if (method === 'cash') cash += amountFils + tipFils
  }

  /** One tap. Sometimes the answer is lost, and the screen sends the same thing under the same key. */
  const tap = async <E extends Endpoint>(endpoint: E, options: Record<string, unknown> = {}) => {
    const sent = { ...options, idempotencyKey: rng.id() } as never
    const first = await till.call(endpoint, sent)
    if (endpoint.method !== 'GET' && rng.chance(0.15)) {
      note(`answer lost: ${endpoint.method} ${endpoint.path}`)
      expect(await till.call(endpoint, sent), `sent again: ${endpoint.path}`).toEqual(first)
    }
    return first
  }
  /** What the server may rightly say no to: the night goes on. */
  const mayRefuse = async (codes: string[], work: () => Promise<unknown>) => {
    try {
      await work()
      return true
    } catch (error) {
      const { code } = error as { code?: string }
      if (!code || !codes.includes(code)) throw error
      note(`refused: ${code}`)
      return false
    }
  }

  const readOrder = (id: string) => till.call(orderingApi.order, { params: { id } })
  const freeTables = () => club.tables.filter((id) => !bills.some((b) => b.table === id))
  const promoterOf = () => (rng.chance(0.5) ? rng.pick(club.promoters).id : undefined)
  const newBand = () => `${++bands + 100}`
  const orderOfCheck = async (checkId: string) =>
    (await till.call(paymentsApi.check, { params: { id: checkId } })).orderId

  const opened = await tap(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: FLOAT } })

  // Tickets bought from home in the afternoon.
  for (let i = rng.between(1, 4); i > 0; i--) {
    const requestId = rng.id()
    const people = rng.between(1, 4)
    const body = {
      requestId,
      eventId,
      tierId: club.tierId,
      people,
      name: `Online ${i}`,
      phone: `05000000${10 + i}`,
      ofAge: true as const,
      language: 'en' as const,
    }
    const params = { branchId: company.branchId }
    const { payUrl } = await guest.call(ticketsPublicApi.buy, { params, body })
    // A lost answer: the guest's page sends the same order again.
    if (rng.chance(0.3)) await guest.call(ticketsPublicApi.buy, { params, body })
    await payOnline(t, payUrl)
    await t.drainEvents()
    const status = await guest.call(ticketsPublicApi.status, {
      params: { ...params, id: requestId },
    })
    expect(status.status).toBe('paid')
    const found = await till.call(ticketsApi.find, {
      params: { id: eventId },
      query: { code: status.code as string },
    })
    book.entries.push({
      id: found.entryId,
      places: people,
      arrived: 0,
      paysCover: false,
      code: status.code as string,
    })
    record('online', club.tierFils * people)
    note(`online ticket for ${people}`)
  }

  t.clock.set('2027-01-01T17:00:00Z')

  /** Takes the money for one check, by cash or card. */
  const payCheck = async (checkId: string, deposit?: Bill['deposit']) => {
    for (let go = 0; go < 5; go++) {
      const check = await till.call(paymentsApi.check, { params: { id: checkId } })
      if (check.status === 'paid') return
      if (check.openFils <= 0) {
        await tap(orderingApi.closeFree, { params: { id: checkId } })
        return
      }
      if (deposit && deposit.left > 0) {
        const amountFils = Math.min(deposit.left, check.openFils)
        await tap(paymentsApi.pay, {
          params: { id: checkId },
          body: { paymentId: rng.id(), method: 'deposit', amountFils, tipFils: 0, depositId: deposit.id },
        })
        deposit.left -= amountFils
        record('deposit', amountFils)
        continue
      }
      const tipFils = rng.chance(0.3) ? rng.pick([100, 500, 1_000, 2_000]) : 0
      const paymentId = rng.id()
      if (rng.chance(0.5)) {
        await tap(paymentsApi.pay, {
          params: { id: checkId },
          body: { paymentId, method: 'cash', amountFils: check.cashDueFils, tipFils },
        })
        record('cash', check.cashDueFils, tipFils)
        continue
      }
      await tap(paymentsApi.startCard, {
        params: { id: checkId },
        body: { paymentId, amountFils: check.openFils, tipFils },
      })
      const approved = rng.chance(0.9)
      await tap(paymentsApi.cardResult, {
        params: { id: paymentId },
        body: { result: approved ? 'approved' : 'declined' },
      })
      if (approved) record('card', check.openFils, tipFils)
    }
    throw new Error('A check was not paid in five goes')
  }

  const settleMinimum = async (orderId: string) => {
    const minimum = await till.call(nightlifeApi.tillMinimum, { params: { id: orderId } })
    if (!minimum || minimum.remainingFils === 0) return
    const waive = rng.chance(0.2)
    await tap(nightlifeApi.tillShortfall, {
      params: { id: orderId },
      body: waive ? { action: 'waive', reason: 'Regular guest' } : { action: 'charge' },
    })
    if (waive) book.waived.add(orderId)
    note(`${waive ? 'let go' : 'charged'} ${minimum.remainingFils} short of the minimum`)
  }

  const releaseIfHeld = async (bill: Bill) => {
    if (!bill.tabId || !bill.card) return
    await t.drainEvents()
    const still = (await till.call(nightlifeApi.tabs)).find((x) => x.id === bill.tabId)
    if (still?.holdState === 'held') await tap(nightlifeApi.releaseHold, { params: { id: bill.tabId } })
  }

  /** The bill is paid and the party goes. A tab nothing was served on is closed instead. */
  const settle = async (bill: Bill) => {
    await settleMinimum(bill.orderId)
    const order = await readOrder(bill.orderId)
    if (bill.tabId && !order.lines.some((l) => l.state === 'sent')) {
      await tap(nightlifeApi.closeTab, { params: { id: bill.tabId } })
      note('empty tab closed')
    } else if (order.checks.every((c) => c.totals.totalFils === 0 && c.lines.length === 0)) {
      // A table that ordered nothing and was let off its minimum: there is no bill, the order is called off.
      await tap(orderingApi.cancelOrder, { params: { id: order.id }, body: { reason: 'Left', made: false } })
      note('empty table closed')
    } else {
      for (const check of order.checks.filter((c) => c.status === 'open'))
        await payCheck(check.id, bill.deposit)
      await releaseIfHeld(bill)
      note(`paid order ${order.number}`)
    }
    bills.splice(bills.indexOf(bill), 1)
  }

  /** A tab that arrives at a booked table is that party: their minimum, their deposit, their promoter. */
  const sitDown = (bill: Bill, table: string) => {
    if (bill.held || !club.minimums.some((m) => m.tableId === table)) return
    bill.held = true
    const booked = reserved.get(table)
    if (!booked) return
    reserved.delete(table)
    bill.deposit = booked.deposit
    if (booked.promoter) book.traced.bookings.set(bill.orderId, booked.promoter)
    note(`the booked party sits down${booked.deposit ? ' with a deposit' : ''}`)
  }

  const admit = async (entry: Entry | undefined, people: number) => {
    const band = newBand()
    const idDocument = 'emirates_id' as const
    const done = await mayRefuse(['at_capacity'], async () => {
      const result = await tap(nightlifeApi.admit, {
        params: { id: eventId },
        body: { admissionId: rng.id(), entryId: entry?.id, people, wristband: band, idDocument },
      })
      if (result.checkId) {
        doorChecks.push({ checkId: result.checkId, entry })
        const orderId = await orderOfCheck(result.checkId)
        book.orders.add(orderId)
        if (entry?.promoter) book.traced.covers.set(orderId, entry.promoter)
      }
    })
    if (!done) {
      expect(book.inside + people, 'refused for being full').toBeGreaterThan(club.allowedInside)
      return
    }
    book.inside += people
    book.admitted += people
    expect(book.inside, 'more inside than may be').toBeLessThanOrEqual(club.allowedInside)
    book.bands.set(band, { first: people, inside: people, entry })
    if (entry) {
      entry.arrived += people
      if (entry.promoter) book.came.set(entry.promoter, (book.came.get(entry.promoter) ?? 0) + people)
    }
    note(`${people} in, band ${band}`)
  }

  const doorPays = async () => {
    const next = doorChecks.shift()
    if (next) await payCheck(next.checkId)
  }

  const actionsOfTheNight: [number, () => Promise<unknown>][] = [
    // At the door.
    [3, () => admit(undefined, rng.between(1, 4))],
    [
      2,
      async () => {
        const plusOnes = rng.between(0, 3)
        const promoter = promoterOf()
        const paysCover = rng.chance(0.4)
        const { id } = await tap(nightlifeApi.addEntry, {
          params: { id: eventId },
          body: {
            kind: 'guest',
            name: `Guest ${rng.between(1, 999)}`,
            plusOnes,
            promoterId: promoter,
            paysCover,
          },
        })
        book.entries.push({ id, places: 1 + plusOnes, arrived: 0, promoter, paysCover })
      },
    ],
    [
      3,
      async () => {
        const entry = rng.pick(book.entries.filter((e) => e.arrived < e.places))
        if (entry) await admit(entry, rng.between(1, entry.places - entry.arrived))
      },
    ],
    [
      1,
      async () => {
        const plusOnes = rng.between(0, 2)
        const promoter = promoterOf()
        const { id, checkId } = await tap(nightlifeApi.addEntry, {
          params: { id: eventId },
          body: { kind: 'ticket', name: `Ticket ${rng.between(1, 999)}`, plusOnes, promoterId: promoter },
        })
        const entry: Entry = { id, places: 1 + plusOnes, arrived: 0, promoter, paysCover: false }
        book.entries.push(entry)
        const orderId = await orderOfCheck(checkId as string)
        book.orders.add(orderId)
        if (promoter) book.traced.covers.set(orderId, promoter)
        await payCheck(checkId as string)
        await t.drainEvents()
        await admit(entry, entry.places)
      },
    ],
    [2, doorPays],
    [
      1,
      async () => {
        const [band, was] = rng.pick([...book.bands].filter(([, b]) => b.inside > 0)) ?? []
        if (!band || !was) return
        const people = rng.between(1, was.inside)
        await tap(nightlifeApi.exit, {
          params: { id: eventId },
          body: { exitId: rng.id(), people, wristband: band },
        })
        was.inside -= people
        book.inside -= people
        note(`${people} out, band ${band}`)
      },
    ],
    [
      1,
      async () => {
        const [band, was] = rng.pick([...book.bands].filter(([, b]) => b.inside < b.first)) ?? []
        if (!band || !was) return
        const people = rng.between(1, was.first - was.inside)
        const back = await mayRefuse(['at_capacity'], () =>
          tap(nightlifeApi.admit, {
            params: { id: eventId },
            body: { admissionId: rng.id(), entryId: was.entry?.id, people, wristband: band, reentry: true },
          }),
        )
        if (!back) return
        was.inside += people
        book.inside += people
        note(`${people} back, band ${band}`)
      },
    ],
    [
      1,
      async () => {
        const people = rng.between(1, 3)
        await tap(nightlifeApi.refuse, {
          params: { id: eventId },
          body: { people, reason: rng.pick(['under_age', 'intoxicated', 'dress_code']) },
        })
        book.refused += people
      },
    ],

    // VIP tables.
    [
      2,
      async () => {
        const at = rng.pick(club.minimums.filter((m) => freeTables().includes(m.tableId)))
        if (!at) return
        const promoter = promoterOf()
        const name = `VIP ${rng.between(1, 99_999)}`
        const booked = await mayRefuse(['table_taken', 'table_booked'], async () => {
          const { id } = await tap(nightlifeApi.bookTable, {
            body: {
              eventId,
              tableId: at.tableId,
              name,
              phone: '0501112233',
              covers: rng.between(2, 8),
              promoterId: promoter,
            },
          })
          let deposit: Bill['deposit']
          if (rng.chance(0.5)) {
            const paymentId = rng.id()
            const method = rng.pick(['cash', 'card'] as const)
            const amountFils = rng.pick([5_000, 20_000])
            await tap(nightlifeApi.bookingDeposit, {
              params: { id },
              body: { paymentId, method, amountFils },
            })
            record(method, amountFils)
            deposit = { id: paymentId, left: amountFils }
          }
          // Some sit down now; others come later and open a tab at their table.
          if (rng.chance(0.4)) {
            reserved.set(at.tableId, { promoter, deposit })
            note(`table booked: ${name}${deposit ? ', deposit' : ''}`)
            return
          }
          const { orderId } = await tap(nightlifeApi.seatBooking, { params: { id } })
          await idChecked(till, orderId)
          book.orders.add(orderId)
          if (promoter) book.traced.bookings.set(orderId, promoter)
          bills.push({ orderId, kind: 'table', table: at.tableId, card: false, held: true, deposit })
          note(`table booked and seated: ${name}${deposit ? ', deposit' : ''}`)
        })
        if (!booked) return
      },
    ],

    // Tabs.
    [
      3,
      async () => {
        const table = rng.chance(0.5) ? rng.pick(freeTables()) : undefined
        const band = rng.chance(0.5) ? rng.pick([...book.bands.keys()]) : undefined
        if (band && bills.some((b) => b.wristband === band)) return
        const card = rng.chance(0.4)
        const { id, orderId } = await tap(nightlifeApi.openTab, {
          body: {
            name: `Tab ${rng.between(1, 99_999)}`,
            tableId: table,
            covers: table ? rng.between(1, 6) : undefined,
            wristband: band,
            card: card
              ? { amountFils: rng.pick([3_000, 20_000, 100_000]), approvalCode: `H${++holds}` }
              : undefined,
          },
        })
        await idChecked(till, orderId)
        book.orders.add(orderId)
        const promoter = band ? book.bands.get(band)?.entry?.promoter : undefined
        if (promoter) book.traced.tabs.set(orderId, promoter)
        const bill: Bill = { orderId, kind: 'tab', tabId: id, table, wristband: band, card }
        bills.push(bill)
        if (table) sitDown(bill, table)
        note(`tab opened${table ? ' at a table' : ''}${card ? ' with a card' : ''}`)
      },
    ],
    [
      8,
      async () => {
        const bill = rng.pick(bills)
        if (!bill) return
        const item = rng.pick([menu.items.mojito, menu.items.latte, menu.items.margherita])
        if (bill.tabId && rng.chance(0.6)) {
          await tap(nightlifeApi.addDrink, { params: { id: bill.tabId }, body: { menuItemId: item } })
        } else {
          await tap(orderingApi.addLines, {
            params: { id: bill.orderId },
            body: { lines: [{ menuItemId: item, qty: rng.pick([1_000, 2_000]) }], send: true },
          })
        }
      },
    ],
    [
      2,
      async () => {
        const bill = rng.pick(bills.filter((b) => b.tabId))
        if (!bill?.tabId) return
        await mayRefuse(['nothing_to_repeat'], () =>
          tap(nightlifeApi.repeatRound, { params: { id: bill.tabId } }),
        )
      },
    ],
    [
      3,
      async () => {
        const bill = rng.pick(bills)
        if (!bill) return
        await tap(nightlifeApi.sellPackage, {
          params: { id: bill.orderId },
          body: { menuItemId: menu.items.bottle, choices: [] },
        })
        note('bottle sold')
      },
    ],
    [
      3,
      async () => {
        const run = rng.pick(await till.call(nightlifeApi.bottleRuns))
        if (!run) return
        if (run.state === 'waiting') await tap(nightlifeApi.takeBottle, { params: { id: run.id }, body: {} })
        if (rng.chance(0.8)) {
          await tap(nightlifeApi.deliverBottle, { params: { id: run.id } })
          book.bottlesDelivered += 1
        }
      },
    ],
    [
      2,
      async () => {
        const bill = rng.pick(bills.filter((b) => b.tabId && !b.table))
        const table = rng.pick(freeTables())
        if (!bill?.tabId || !table) return
        const moved = await mayRefuse(['table_taken', 'table_booked'], () =>
          tap(nightlifeApi.moveTab, {
            params: { id: bill.tabId },
            body: { tableId: table, covers: rng.between(1, 6) },
          }),
        )
        if (moved) {
          bill.table = table
          sitDown(bill, table)
        }
        note('tab moved to a table')
      },
    ],
    [
      2,
      async () => {
        const bill = rng.pick(bills)
        if (!bill) return
        const line = rng.pick(
          (await readOrder(bill.orderId)).lines.filter((l) => l.state === 'sent' && l.grossFils > 0),
        )
        if (!line) return
        const given = await mayRefuse(['comp_limit', 'already_free', 'discount_in_the_way'], () =>
          tap(nightlifeApi.giveComp, { body: { orderId: bill.orderId, lineId: line.id, note: 'Birthday' } }),
        )
        if (given) book.compFils += line.grossFils
      },
    ],
    [
      2,
      async () => {
        const bill = rng.pick(bills.filter((b) => b.wristband))
        if (!bill?.wristband) return
        const band = bill.wristband
        const used = await mayRefuse(
          ['no_credit', 'nothing_to_pay', 'credit_for_drinks', 'discount_in_the_way'],
          () => tap(nightlifeApi.useCredit, { params: { id: bill.orderId }, body: { wristband: band } }),
        )
        const promoter = book.bands.get(band)?.entry?.promoter
        if (used && promoter) book.traced.credit.set(bill.orderId, promoter)
      },
    ],
    [
      2,
      async () => {
        const bill = rng.pick(bills)
        if (bill) await settle(bill)
      },
    ],
    [
      1,
      async () => {
        const bill = rng.pick(bills.filter((b) => b.tabId))
        if (!bill?.tabId) return
        const order = await readOrder(bill.orderId)
        if (order.openFils <= 0 || order.checks.some((c) => c.paidFils > 0)) return
        const heldBefore = bill.deposit?.left ?? 0
        const out = await tap(nightlifeApi.walkOut, {
          params: { id: bill.tabId },
          body: bill.card && rng.chance(0.5) ? { approvalCode: `W${++holds}` } : {},
        })
        const stillHeld = (await till.call(paymentsApi.deposits)).find((d) => d.id === bill.deposit?.id)
        const usedFils = heldBefore - (stillHeld?.leftFils ?? 0)
        if (usedFils > 0) {
          record('deposit', usedFils)
          // Used up before anything is asked of the card or owed.
          if (stillHeld) expect(out.capturedFils + out.outstandingFils, 'deposit not used first').toBe(0)
        }
        if (bill.deposit) bill.deposit.left = stillHeld?.leftFils ?? 0
        if (out.capturedFils > 0) record('card', out.capturedFils)
        if (out.outstandingFils > 0) record('house_account', out.outstandingFils)
        book.capturedFils += out.capturedFils
        bills.splice(bills.indexOf(bill), 1)
        note(`walked out: ${out.capturedFils} from the card, ${out.outstandingFils} owed`)
      },
    ],

    // Cars.
    [
      2,
      async () => {
        const bill = rng.chance(0.5) ? rng.pick(bills) : undefined
        const car = await tap(valetApi.park, {
          body: { plate: `DXB ${rng.between(1, 99_999)}`, orderId: bill?.orderId },
        })
        cars.push({ id: car.id, url: car.url, state: 'parked' })
      },
    ],
    [
      2,
      async () => {
        const car = rng.pick(cars)
        if (!car) return
        const params = { branchId: company.branchId, token: car.url.split('/').at(-1) as string }
        if (car.state === 'parked') {
          await guest.call(valetPublicApi.ask, { params })
          car.state = 'asked'
        } else if (car.state === 'asked') {
          await tap(valetApi.mark, { params: { id: car.id }, body: { status: 'ready' } })
          car.state = 'ready'
        } else {
          await tap(valetApi.mark, { params: { id: car.id }, body: { status: 'returned' } })
          cars.splice(cars.indexOf(car), 1)
        }
      },
    ],
  ]
  const weighted = actionsOfTheNight.flatMap(([weight, act]) => Array.from({ length: weight }, () => act))

  // From nine in the evening until well past midnight.
  const minutes = Math.floor(390 / actions)
  for (let i = 0; i < actions; i++) {
    await rng.pick(weighted)()
    await t.drainEvents()
    t.clock.advance({ minutes: rng.between(1, Math.max(1, minutes)) })
  }

  // Closing time: everybody is asked to pay, and everything is put away.
  note('closing')
  for (const run of await till.call(nightlifeApi.bottleRuns)) {
    if (run.state === 'waiting') await tap(nightlifeApi.takeBottle, { params: { id: run.id }, body: {} })
    await tap(nightlifeApi.deliverBottle, { params: { id: run.id } })
    book.bottlesDelivered += 1
  }
  while (doorChecks.length > 0) await doorPays()
  for (const bill of [...bills]) await settle(bill)
  for (const car of cars) await tap(valetApi.mark, { params: { id: car.id }, body: { status: 'returned' } })
  await t.drainEvents()

  const counted = await tap(paymentsApi.countShift, {
    params: { id: opened.id },
    body: {
      notes: [
        { fils: 100_000, count: Math.floor(cash / 100_000) },
        { fils: 1, count: cash % 100_000 },
      ],
    },
  })
  expect(counted.differenceFils, 'drawer against the notebook').toBe(0)
  await tap(paymentsApi.closeShift, { params: { id: opened.id }, body: { toSafeFils: cash - FLOAT } })
  await t.drainEvents()
  return book
}
