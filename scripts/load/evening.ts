/**
 * The evening itself. Every screen holds its live connection and reads again what it shows when told to, as the real
 * pages do. Parties arrive, order through a waiter or their own phone, the kitchen bumps the tickets, and they pay.
 */
import {
  floorApi,
  guestOrderingApi,
  identityApi,
  inboxApi,
  orderingApi,
  paymentsApi,
  reservationsApi,
} from '@mubinflow/contracts'
import { coalesce, gapFor } from '../../apps/web/src/shared/api/coalesce.ts'
import { type Address, addressOf, Caller, Refused, type Stopwatch } from './http.ts'
import type { Branch, Company, Dish, Screen } from './setup.ts'

export interface Pace {
  /** Length of the evening. */
  seconds: number
  /** Parties arriving per branch and minute. */
  ratePerMinute: number
  /** Share of parties that order from their own phone. */
  phones: number
  /** From ordering until asking for the bill. Longer than the kitchen takes, or food piles up unserved. */
  eatSeconds: [number, number]
  /** How long a ticket waits before the kitchen starts it, and then until it is ready. */
  kitchenSeconds?: [[number, number], [number, number]]
}

/** What the server said yes to. The database must hold exactly this afterwards. */
export interface Promised {
  /** Order id to the number of dishes sent on it. */
  lines: Map<string, number>
  /** Orders that were paid in full, with what was paid. */
  paid: Map<string, number>
  sentTwice: number
  skippedFull: number
  failures: string[]
  liveMessages: number
  partiesServed: number
  /** Every screen opening at the same moment, as after the server was restarted: until the last one had its data. */
  allOpenedMs: number
}

const between = (from: number, to: number) => from + Math.random() * (to - from)
const pick = <T>(from: readonly T[]): T => from[Math.floor(Math.random() * from.length)] as T
const wait = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1_000))

const order = (dishes: Dish[], from: number, to: number) =>
  Array.from({ length: Math.round(between(from, to)) }, () => {
    const dish = pick(dishes)
    return { menuItemId: dish.id, qty: 1_000, options: dish.options }
  })

interface Seat {
  screen: Screen
  caller: Caller
}

class BranchEvening {
  readonly #base: Address
  readonly #watch: Stopwatch
  readonly #company: Company
  readonly #branch: Branch
  readonly #index: number
  readonly #promised: Promised
  readonly #sockets: WebSocket[] = []
  readonly #seats: Seat[]
  readonly #freeTables: string[]
  readonly #freeGuestTables: Branch['guestTables']
  readonly #bumping = new Set<string>()
  readonly #background = new Set<Promise<unknown>>()
  #open = true
  #kitchenTimes: NonNullable<Pace['kitchenSeconds']> = [
    [2, 8],
    [5, 15],
  ]

  constructor(
    base: Address,
    watch: Stopwatch,
    company: Company,
    branch: Branch,
    index: number,
    promised: Promised,
  ) {
    this.#base = base
    this.#watch = watch
    this.#company = company
    this.#branch = branch
    this.#index = index
    this.#promised = promised
    this.#seats = branch.screens.map((screen) => ({
      screen,
      caller: new Caller(base, watch, { ...screen, branchId: branch.id }),
    }))
    this.#freeTables = [...branch.tables]
    this.#freeGuestTables = [...branch.guestTables]
  }

  /** Anything refused is kept: the evening goes on, and the report shows it. */
  #later(what: string, work: () => Promise<unknown>): void {
    const running = work()
      .catch((error: unknown) => {
        this.#promised.failures.push(
          `${what}: ${error instanceof Refused ? error.message : String((error as Error).stack ?? error)}`,
        )
      })
      .finally(() => this.#background.delete(running))
    this.#background.add(running)
  }

  /** What a screen shows, and which announcements make it read that again. */
  #reads(seat: Seat): { topics: string[]; path?: string; read: () => Promise<unknown> }[] {
    const c = seat.caller
    const board = () => c.call(orderingApi.board)
    switch (seat.screen.job) {
      case 'till':
        return [
          { topics: ['ordering'], path: orderingApi.board.path, read: board },
          { topics: ['payments'], read: () => c.call(paymentsApi.till) },
        ]
      case 'waiter':
        return [
          { topics: ['ordering'], path: orderingApi.board.path, read: board },
          { topics: ['ordering.calls'], read: () => c.call(guestOrderingApi.desk) },
        ]
      case 'kitchen':
        return [{ topics: ['ordering'], path: orderingApi.kitchen.path, read: () => this.#kitchen(seat) }]
      case 'host':
        return [
          { topics: ['floor'], read: () => c.call(floorApi.getPlan) },
          { topics: ['floor'], read: () => c.call(floorApi.listTables) },
          { topics: ['reservations', 'floor'], read: () => c.call(reservationsApi.day, { query: {} }) },
        ]
      case 'manager':
        return [
          { topics: ['notifications'], read: () => c.call(identityApi.listNotifications, { query: {} }) },
          { topics: ['inbox', 'inbox.calls'], read: () => c.call(inboxApi.unread) },
          { topics: ['identity'], read: () => c.call(identityApi.me) },
        ]
    }
  }

  async openScreens(): Promise<void> {
    await Promise.all(
      this.#seats.map(async (seat) => {
        // One read at a time for each thing shown, as the web app does.
        const reads = this.#reads(seat).map(({ topics, path, read }) => ({
          topics,
          read: coalesce(read, gapFor(path)),
        }))
        const live = addressOf(this.#base, '/api/live').replace('http', 'ws')
        const socket = new WebSocket(`${live}/api/live`, {
          headers: {
            authorization: `Bearer ${seat.screen.token}`,
            'x-device-token': seat.screen.deviceToken,
          },
        } as unknown as string[])
        this.#sockets.push(socket)
        await new Promise<void>((resolve, reject) => {
          socket.addEventListener('message', () => resolve(), { once: true })
          socket.addEventListener('error', () => reject(new Error('A screen could not listen')), {
            once: true,
          })
        })
        socket.addEventListener('message', (event) => {
          const { topic, branchId } = JSON.parse(String(event.data)) as {
            topic: string
            branchId: string | null
          }
          this.#promised.liveMessages += 1
          if (branchId && branchId !== this.#branch.id) return
          for (const { topics, read } of reads) {
            if (topics.includes(topic) && this.#open) this.#later(`${seat.screen.job} reading`, read)
          }
        })
        socket.addEventListener('close', (event) => {
          if (this.#open)
            this.#promised.failures.push(`A ${seat.screen.job} screen was cut off: ${event.code}`)
        })
        for (const { read } of reads) this.#later(`${seat.screen.job} opening`, read)
      }),
    )
    await this.#quiet()
  }

  /** Until nothing this branch started is still under way. */
  async #quiet(): Promise<void> {
    while (this.#background.size > 0) await Promise.all(this.#background)
  }

  /** A kitchen screen: looks at the tickets and moves on the ones that are its own. */
  async #kitchen(seat: Seat): Promise<void> {
    const stations = this.#seats.filter((s) => s.screen.job === 'kitchen')
    const mine = stations.indexOf(seat)
    const { tickets } = await seat.caller.call(orderingApi.kitchen, { query: {} })
    for (const ticket of tickets) {
      if (ticket.state !== 'new' || this.#bumping.has(ticket.id)) continue
      const hash = Number.parseInt(ticket.id.slice(-6), 16)
      if (hash % stations.length !== mine) continue
      this.#bumping.add(ticket.id)
      this.#later('bumping', async () => {
        const params = { id: ticket.id }
        await wait(between(...this.#kitchenTimes[0]))
        await seat.caller.call(orderingApi.bumpTicket, { params, body: { from: 'new' } })
        await wait(between(...this.#kitchenTimes[1]))
        await seat.caller.call(orderingApi.bumpTicket, { params, body: { from: 'preparing' } })
        // Somebody carries it out as soon as it is ready. Without that, ready food would pile up on every screen.
        await wait(between(1, 3))
        await this.#seat('waiter').caller.call(orderingApi.serve, { params: { id: ticket.orderId } })
      })
    }
  }

  #seat(job: Screen['job']): Seat {
    return pick(this.#seats.filter((s) => s.screen.job === job))
  }

  #count(orderId: string, lines: number): void {
    this.#promised.lines.set(orderId, (this.#promised.lines.get(orderId) ?? 0) + lines)
  }

  /** Bad Wi-Fi: now and then the same thing goes out twice at the same moment, with the same key. */
  async #maybeTwice<T>(send: (key: string) => Promise<T>): Promise<T> {
    const key = crypto.randomUUID()
    if (Math.random() > 0.08) return send(key)
    this.#promised.sentTwice += 1
    const [first] = await Promise.all([send(key), send(key)])
    return first
  }

  async #waiterParty(pace: Pace): Promise<void> {
    const table = this.#freeTables.shift()
    if (!table) {
      this.#promised.skippedFull += 1
      return
    }
    const waiter = this.#seat('waiter').caller
    const opened = await this.#maybeTwice((key) =>
      waiter.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table], covers: 2 }, key }),
    )
    const params = { id: opened.id }
    const send = async (lines: ReturnType<typeof order>) => {
      await this.#maybeTwice((key) =>
        waiter.call(orderingApi.addLines, { params, body: { lines, send: true }, key }),
      )
      this.#count(opened.id, lines.length)
    }
    await send(order(this.#company.dishes, 2, 6))
    if (Math.random() < 0.25) {
      await wait(between(...pace.eatSeconds) / 2)
      await send(order(this.#company.dishes, 1, 3))
    }
    await wait(between(...pace.eatSeconds))
    await waiter.call(orderingApi.serve, { params })
    await this.#pay(opened.id, waiter)
    this.#freeTables.push(table)
  }

  async #pay(orderId: string, waiter: Caller): Promise<void> {
    const till = this.#seat('till').caller
    const current = await waiter.call(orderingApi.order, { params: { id: orderId } })
    let paid = 0
    for (const check of current.checks) {
      if (check.openFils === 0) continue
      const params = { id: check.id }
      const paymentId = crypto.randomUUID()
      if (Math.random() < 0.3) {
        await this.#maybeTwice((key) =>
          till.call(paymentsApi.pay, {
            params,
            body: { paymentId, method: 'cash', amountFils: check.openFils },
            key,
          }),
        )
      } else {
        await waiter.call(paymentsApi.startCard, { params, body: { paymentId, amountFils: check.openFils } })
        await this.#maybeTwice((key) =>
          waiter.call(paymentsApi.cardResult, {
            params: { id: paymentId },
            body: { result: 'approved' },
            key,
          }),
        )
      }
      paid += check.openFils
    }
    this.#promised.paid.set(orderId, paid)
    this.#promised.partiesServed += 1
  }

  async #phoneParty(pace: Pace, number: number): Promise<void> {
    const table = this.#freeGuestTables.shift()
    if (!table) return this.#waiterParty(pace)
    const phone = new Caller(this.#base, this.#watch, {
      address: `10.${this.#index}.${(number >> 8) & 255}.${number & 255}`,
    })
    await phone.call(guestOrderingApi.scan, { body: { code: table.code } })
    const look = () => Promise.all([phone.call(guestOrderingApi.menu), phone.call(guestOrderingApi.state)])
    await look()
    // The page asks every six seconds what changed, for as long as it is open.
    let there = true
    const polling = (async () => {
      while (there) {
        await wait(6)
        if (there) await look()
      }
    })()
    try {
      await wait(between(5, 15))
      const lines = order(this.#company.dishes, 1, 4)
      await this.#maybeTwice((key) => phone.call(guestOrderingApi.send, { body: { lines }, key }))
      const till = this.#seat('till').caller
      const { orders } = await till.call(orderingApi.board)
      const mine = orders.find((o) => o.tableIds.includes(table.id))
      if (!mine) throw new Error('The order from a phone is not on the board')
      this.#count(mine.id, lines.length)
      await wait(between(...pace.eatSeconds))
      await till.call(orderingApi.serve, { params: { id: mine.id } })
      await this.#pay(mine.id, this.#seat('waiter').caller)
    } finally {
      there = false
      await polling
    }
    this.#freeGuestTables.push(table)
  }

  /** Lets parties arrive for as long as the evening lasts, and waits until the last one has gone. */
  async play(pace: Pace): Promise<void> {
    this.#kitchenTimes = pace.kitchenSeconds ?? this.#kitchenTimes
    const ends = Date.now() + pace.seconds * 1_000
    const parties: Promise<unknown>[] = []
    let number = 0
    for (;;) {
      // Arrivals do not keep time with each other: on average the given number a minute.
      await wait(-Math.log(1 - Math.random()) * (60 / pace.ratePerMinute))
      if (Date.now() >= ends) break
      number += 1
      const own = Math.random() < pace.phones
      const n = number
      parties.push(
        (own ? this.#phoneParty(pace, n) : this.#waiterParty(pace)).catch((error: unknown) => {
          this.#promised.failures.push(`a party: ${String((error as Error).message)}`)
        }),
      )
    }
    await Promise.all(parties)
    await this.#quiet()
  }

  close(): void {
    this.#open = false
    for (const socket of this.#sockets) socket.close()
  }
}

export async function playEvening(
  base: Address,
  watch: Stopwatch,
  company: Company,
  pace: Pace,
): Promise<Promised> {
  const promised: Promised = {
    lines: new Map(),
    paid: new Map(),
    sentTwice: 0,
    skippedFull: 0,
    failures: [],
    liveMessages: 0,
    partiesServed: 0,
    allOpenedMs: 0,
  }
  const branches = company.branches.map((b, i) => new BranchEvening(base, watch, company, b, i, promised))
  const opening = Date.now()
  await Promise.all(branches.map((b) => b.openScreens()))
  promised.allOpenedMs = Date.now() - opening
  watch.running = true
  await Promise.all(branches.map((b) => b.play(pace)))
  watch.running = false
  for (const branch of branches) branch.close()
  return promised
}
