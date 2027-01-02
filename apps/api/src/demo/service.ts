import {
  Allergen,
  type Channel,
  type Order,
  type OrderLineRequest,
  orderingApi,
  returnsApi,
} from '@mubinflow/contracts'
import { placeGuestOrder } from '../modules/ordering/index.ts'
import { ApiError, type Client } from '../platform/local-client.ts'
import type { Crew } from './crew.ts'
import type { DemoGuest } from './guests.ts'
import type { DemoDish } from './menu.ts'
import type { DemoPerson } from './team.ts'
import type { Tills } from './till.ts'
import { type DemoVenue, minutesAfter } from './venue.ts'

/** What is needed to serve somebody. */
export interface House {
  venue: DemoVenue
  crew: Crew
  dishes: DemoDish[]
  tills: Tills
}

export interface Party {
  guest: DemoGuest | null
  size: number
  arrives: Date
  /** What they nearly always have. */
  usual: string[]
}

/** One thing that happens at one moment. */
export interface Moment {
  when: Date
  happens: () => Promise<void>
}

const COURSE = { drink: 0, shisha: 0, starter: 1, main: 2, dessert: 3 } as const

/** What a party has, with its favourites first. */
function choose({ venue: { dice }, dishes: all }: House, party: Party, away = false): OrderLineRequest[] {
  // Shisha stays at the table: the system would not let it out of the door.
  const dishes = away ? all.filter((d) => d.course !== 'shisha') : all
  const had = new Map<DemoDish, number>()
  const add = (dish: DemoDish) => had.set(dish, (had.get(dish) ?? 0) + 1)
  const some = (course: DemoDish['course']) => add(dice.weighted(dishes.filter((d) => d.course === course)))
  const favourites = party.usual.filter(() => dice.chance(0.85))
  for (const name of favourites) {
    const dish = dishes.find((d) => d.name === name)
    if (dish) add(dish)
  }
  for (let person = favourites.length ? 1 : 0; person < party.size; person++) {
    if (dice.chance(0.9)) some('main')
    if (dice.chance(0.45)) some('starter')
    if (dice.chance(0.85)) some('drink')
    if (dice.chance(0.25)) some('dessert')
  }
  if (!away && party.size > 1 && party.arrives.getUTCHours() >= 15 && dice.chance(0.12)) some('shisha')
  if (had.size === 0) some('drink')
  return [...had].map(([dish, portions]) => ({
    menuItemId: dish.id,
    qty: portions * 1_000,
    course: COURSE[dish.course],
    options: dish.questions.map((options) => ({
      optionId: (dice.chance(0.6) ? options[0] : dice.pick(options)) ?? '',
      qty: 1,
    })),
  }))
}

/** Does something with alcohol or shisha in it, showing an ID when the till asks for one. */
async function withId(client: Client, orderId: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'id_check') throw error
    const { kind } = error.details as { kind: 'alcohol' | 'shisha' }
    await client.call(orderingApi.idCheck, {
      params: { id: orderId },
      body: { kind, outcome: 'passed', document: 'emirates_id' },
    })
    await work()
  }
}

/** Sends the order to the kitchen. When something would hurt the guest, the waiter offers the rest. */
async function takeOrder(
  house: House,
  waiter: DemoPerson,
  orderId: string,
  lines: OrderLineRequest[],
): Promise<void> {
  const client = await house.crew.signIn(waiter)
  const send = (wanted: OrderLineRequest[]) =>
    client.call(orderingApi.addLines, { params: { id: orderId }, body: { lines: wanted, send: true } })
  try {
    await withId(client, orderId, () => send(lines))
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'allergy') throw error
    const unsafe = new Set((error.details as { lines: { index: number }[] }).lines.map((l) => l.index))
    const safe = lines.filter((_, i) => !unsafe.has(i))
    await withId(client, orderId, () =>
      send(safe.length > 0 ? safe : lines.map((l) => ({ ...l, confirmAllergy: true }))),
    )
  }
}

/** From the kitchen screen to the table. */
function cook(house: House, waiter: DemoPerson, ordered: Date, orderId: () => string | null): Moment[] {
  const { venue, crew } = house
  const chef = crew.pick('kitchen')
  let tickets: string[] = []
  const bump = async (from: 'new' | 'preparing') => {
    const kitchen = await crew.signIn(chef)
    for (const id of tickets) {
      const body = { from, sawAllergies: [...Allergen.options] }
      await kitchen.call(orderingApi.bumpTicket, { params: { id }, body })
    }
  }
  return [
    {
      when: minutesAfter(ordered, venue.dice.between(1, 4)),
      happens: async () => {
        const id = orderId()
        if (!id) return
        const board = await (await crew.signIn(chef)).call(orderingApi.kitchen, { query: {} })
        tickets = board.tickets.filter((t) => t.orderId === id && t.state === 'new').map((t) => t.id)
        await bump('new')
      },
    },
    {
      when: minutesAfter(ordered, venue.dice.between(9, 24)),
      happens: async () => {
        const id = orderId()
        if (!id || tickets.length === 0) return
        await bump('preparing')
        await (await crew.signIn(waiter)).call(orderingApi.serve, { params: { id } })
      },
    },
  ]
}

/** Now and then a dish goes back, or a regular gets something off. The manager decides. */
async function putRight({ venue: { dice }, crew }: House, party: Party, order: Order): Promise<Order> {
  const params = { id: order.id }
  const manager = () => crew.signIn(crew.pick('manager'))
  const [line] = order.lines.filter((l) => l.state === 'sent')
  if (order.lines.length > 2 && line && dice.chance(0.03)) {
    const reason = dice.pick(['Took too long', 'Not good enough'])
    const client = await manager()
    // Through the returns book, as a venue would, so that its page has a history to show.
    await client.call(returnsApi.record, {
      params: { id: line.id },
      body: {
        problem:
          reason === 'Took too long' ? 'late' : dice.pick(['cold', 'not_liked', 'burnt_or_raw'] as const),
        source: reason === 'Took too long' ? 'service' : dice.pick(['kitchen', 'taste', 'unknown'] as const),
        outcome: 'removed',
        reason,
      },
    })
    return client.call(orderingApi.order, { params })
  }
  if (line && dice.chance(0.015)) {
    const client = await manager()
    await client.call(returnsApi.record, {
      params: { id: line.id },
      body: { problem: dice.pick(['cold', 'wrong_dish'] as const), source: 'kitchen', outcome: 'remade' },
    })
    return client.call(orderingApi.order, { params })
  }
  if (!dice.chance(party.guest?.habit ? 0.1 : 0.02)) return order
  return (await manager()).call(orderingApi.addDiscount, {
    params,
    body: {
      kind: 'percent',
      value: 1_000,
      reason: party.guest?.habit ? 'Regular guest' : 'Making up for a problem',
    },
  })
}

async function pay(house: House, party: Party, person: DemoPerson, orderId: string): Promise<void> {
  const { venue, crew } = house
  const { dice } = venue
  const client = await crew.signIn(person)
  const params = { id: orderId }
  let order = await putRight(house, party, await client.call(orderingApi.order, { params }))
  if (party.size >= 3 && dice.chance(0.1)) {
    order = await client.call(orderingApi.split, { params, body: { by: 'even', ways: 2 } })
  }
  for (const check of order.checks) {
    if (check.openFils === 0) continue
    const cash = dice.chance(0.28)
    const tip = !cash && dice.chance(0.35) ? dice.between(5, 30) * 100 : 0
    await house.tills.takeMoney(check.id, check.openFils, cash ? 'cash' : 'card', tip, person)
  }
}

/** A party at a table. `sitDown` says at which tables, or null when nothing was free. */
export function atTable(house: House, party: Party, sitDown: () => Promise<string[] | null>): Moment[] {
  const { venue, crew } = house
  const { dice } = venue
  const waiter = crew.pick('waiter')
  // Many scan the code on the table instead of waiting for somebody.
  const ownPhone = party.guest === null && dice.chance(0.25)
  const ordered = minutesAfter(party.arrives, dice.between(5, 11))
  const leaves = minutesAfter(party.arrives, dice.between(45, 100))
  let tableIds: string[] | null = null
  let orderId: string | null = null

  const scan = async (tableId: string): Promise<string> => {
    const placed = await venue.as(null, (ctx) =>
      placeGuestOrder(ctx, { tableId, channel: 'table_qr', lines: choose(house, party) }),
    )
    // Shisha waits until somebody has seen an ID.
    if (placed.waitingLineIds.length > 0) {
      const client = await crew.signIn(waiter)
      await withId(client, placed.orderId, () =>
        client.call(orderingApi.acceptGuestLines, { params: { id: placed.orderId }, body: { accept: true } }),
      )
    }
    return placed.orderId
  }
  const ask = async (tables: string[]): Promise<string> => {
    const order = await (await crew.signIn(waiter)).call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: tables, covers: party.size },
    })
    await takeOrder(house, waiter, order.id, choose(house, party))
    return order.id
  }

  return [
    {
      when: party.arrives,
      happens: async () => {
        tableIds = await sitDown()
      },
    },
    {
      when: ordered,
      happens: async () => {
        const [table] = tableIds ?? []
        if (!tableIds || !table) return
        orderId = await (ownPhone ? scan(table) : ask(tableIds))
      },
    },
    ...cook(house, waiter, ordered, () => orderId),
    {
      when: leaves,
      happens: async () => {
        if (orderId) await pay(house, party, waiter, orderId)
      },
    },
  ]
}

const CALLERS = ['Ali', 'Nadia', 'Tom', 'Reem', 'Chen', 'Sofia', 'Imran', 'Maya']
const TOWERS = ['Marina Crown', 'Princess Tower', 'Cayan Tower', 'Bay Central']

/** Food that leaves the house. */
export function toGo(
  house: House,
  party: Party,
  channel: Extract<Channel, 'takeaway' | 'own_delivery'>,
): Moment[] {
  const { venue, crew } = house
  const { dice } = venue
  const cashier = crew.pick('cashier')
  let orderId: string | null = null
  return [
    {
      when: party.arrives,
      happens: async () => {
        const order = await (await crew.signIn(cashier)).call(orderingApi.openOrder, {
          body: {
            channel,
            customerName: dice.pick(CALLERS),
            ...(channel === 'own_delivery'
              ? {
                  phone: `050001${String(dice.between(0, 9_999)).padStart(4, '0')}`,
                  address: `${dice.pick(TOWERS)}, flat ${dice.between(2, 60)}0${dice.between(1, 6)}`,
                }
              : {}),
          },
        })
        orderId = order.id
        await takeOrder(house, cashier, order.id, choose(house, party, true))
      },
    },
    ...cook(house, cashier, party.arrives, () => orderId),
    {
      when: minutesAfter(party.arrives, dice.between(25, 45)),
      happens: async () => {
        if (orderId) await pay(house, party, cashier, orderId)
      },
    },
  ]
}
