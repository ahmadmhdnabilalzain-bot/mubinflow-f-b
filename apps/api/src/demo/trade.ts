/**
 * Weeks of ordinary trade for a small demo venue, through the same endpoints its screens use: staff, guests, sales
 * with a busy end of the week, deliveries, expenses and waste. Every name and number is made up.
 */
import {
  floorApi,
  guestsApi,
  identityApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
  purchasingApi,
  reservationsApi,
  stockApi,
} from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import type { Client } from '../platform/local-client.ts'
import { Dice } from './venue.ts'

/** First names only, and numbers from a range nobody is given. */
const GUESTS = [
  'Noor',
  'Sam',
  'Hessa',
  'Omar',
  'Lina',
  'Yousef',
  'Maya',
  'Tariq',
  'Dana',
  'Karim',
  'Reem',
  'Adam',
]
const STAFF = [
  { name: 'Demo Manager', role: 'manager', pin: '1111' },
  { name: 'Demo Cashier', role: 'cashier', pin: '2222' },
  { name: 'Demo Waiter', role: 'waiter', pin: '3333' },
  { name: 'Demo Chef', role: 'kitchen', pin: '4444' },
] as const

export interface Supply {
  name: string
  nameAr: string
  unit: 'g' | 'ml' | 'pc'
  /** One pack: its name, how much it holds and what it costs in dirhams. */
  pack: [string, number, number]
}

export interface Trade {
  /** Sales on an ordinary day. */
  perDay: number
  supplies: readonly Supply[]
  /** Items that can be sold by the portion. */
  sellable: readonly string[]
}

export interface Opened {
  guestIds: string[]
  supplierId: string
  ingredientIds: string[]
}

/** What is there before the first sale: the people, the guests, the shelves and the supplier. */
export async function openForTrade(owner: Client, trade: Trade, branchId: string): Promise<Opened> {
  for (const person of STAFF) {
    await owner.call(identityApi.createUser, {
      body: {
        name: person.name,
        pin: person.pin,
        roles: [{ branchId, builtinRole: person.role, roleId: null }],
      },
    })
  }
  const guestIds: string[] = []
  for (const [i, name] of GUESTS.entries()) {
    const guest = await owner.call(guestsApi.create, {
      body: { name, phones: [`05000001${String(i).padStart(2, '0')}`] },
    })
    // Most agreed to hear from the venue, some did not.
    if (i % 4 !== 3) {
      await owner.call(guestsApi.setMarketing, { params: { id: guest.id }, body: { channels: ['whatsapp'] } })
    }
    guestIds.push(guest.id)
  }
  const supplierId = newId()
  await owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Demo Supplies Trading', nameAr: 'مؤسسة التوريدات التجريبية', termsDays: 30 },
  })
  const ingredientIds: string[] = []
  for (const item of trade.supplies) {
    const id = newId()
    ingredientIds.push(id)
    await owner.call(stockApi.saveIngredient, {
      params: { id },
      body: {
        name: item.name,
        nameAr: item.nameAr,
        category: 'other',
        baseUnit: item.unit,
        packs: [{ name: item.pack[0], qty: item.pack[1] * 1_000 }],
      },
    })
  }
  return { guestIds, supplierId, ingredientIds }
}

/** One day: a shift, its sales, and on some days a delivery, an expense or something thrown away. */
export async function tradeDay(
  owner: Client,
  trade: Trade,
  opened: Opened,
  ids: Map<string, string>,
  day: string,
  dice: Dice,
): Promise<void> {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  // The week ends busy and starts quiet, as in the UAE.
  const busy = [0.9, 0.7, 0.8, 0.9, 1.1, 1.5, 1.4][weekday] ?? 1
  const float = 30_000
  const shift = await owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: float } })
  let cash = 0
  const sales = Math.max(2, Math.round(trade.perDay * busy) + dice.between(-1, 1))
  for (let n = 0; n < sales; n += 1) {
    const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    if (dice.chance(0.35)) {
      await owner.call(orderingApi.attachGuest, {
        params: { id: order.id },
        body: { guestId: dice.pick(opened.guestIds) },
      })
    }
    const wanted = new Map<string, number>()
    for (let line = dice.between(1, 3); line > 0; line -= 1) {
      const id = ids.get(dice.pick(trade.sellable)) as string
      wanted.set(id, (wanted.get(id) ?? 0) + 1_000)
    }
    const full = await owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [...wanted].map(([menuItemId, qty]) => ({ menuItemId, qty })), send: true },
    })
    const check = full.checks[0]?.id as string
    const due = await owner.call(paymentsApi.check, { params: { id: check } })
    const byCard = dice.chance(0.6)
    const amountFils = byCard ? (full.checks[0]?.totals.totalFils as number) : due.cashDueFils
    const params = { id: check }
    const paymentId = newId()
    if (byCard) {
      await owner.call(paymentsApi.startCard, { params, body: { paymentId, amountFils, tipFils: 0 } })
      await owner.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
    } else {
      await owner.call(paymentsApi.pay, { params, body: { paymentId, method: 'cash', amountFils } })
    }
    if (!byCard) cash += amountFils
  }
  await owner.call(paymentsApi.countShift, {
    params: { id: shift.id },
    body: { notes: [{ fils: 25, count: (float + cash) / 25 }] },
  })
  await owner.call(paymentsApi.closeShift, { params: { id: shift.id }, body: { toSafeFils: cash } })

  if (weekday === 1) {
    await owner.call(purchasingApi.receive, {
      body: {
        supplierId: opened.supplierId,
        reference: `DN-${day.replaceAll('-', '')}`,
        lines: trade.supplies.map((item, i) => ({
          ingredientId: opened.ingredientIds[i] as string,
          packName: item.pack[0],
          packQty: item.pack[1] * 1_000,
          packs: dice.between(2, 6) * 1_000,
          priceFils: item.pack[2] * 100,
        })),
      },
    })
    const accounts = await owner.call(ledgerApi.accounts)
    const expense = accounts.find((a) => a.key === 'cleaning')
    if (expense) {
      await owner.call(ledgerApi.addExpense, {
        body: {
          date: day,
          accountId: expense.id,
          grossFils: dice.between(120, 480) * 100,
          paidFrom: 'bank',
          supplierName: 'Demo Cleaning Co',
          branchId: owner.branchId ?? null,
        },
      })
    }
  }
  if (weekday === 3) {
    await owner.call(stockApi.recordUsage, {
      body: {
        kind: 'waste',
        ingredientId: dice.pick(opened.ingredientIds),
        qty: dice.between(100, 900) * 1_000,
        reason: 'expired',
      },
    })
  }
}

/** Tables, and a few bookings for today and the days ahead. */
export async function bookTables(owner: Client, today: string): Promise<void> {
  if ((await owner.call(floorApi.listTables)).length === 0) {
    await owner.call(floorApi.quickSetup, {
      body: { areas: [{ name: 'Dining room', nameAr: 'صالة الطعام', count: 10, seats: 4 }] },
    })
  }
  for (const [i, name] of ['Noor', 'Omar', 'Lina', 'Karim', 'Dana'].entries()) {
    await owner.call(reservationsApi.book, {
      body: {
        date: addDays(today, i < 2 ? 0 : i - 1),
        time: `${19 + (i % 3)}:00`,
        partySize: 2 + (i % 3),
        name,
        phone: `05000002${String(i).padStart(2, '0')}`,
      },
    })
  }
}

export const diceFor = (kind: string) =>
  new Dice([...kind].reduce((seed, c) => seed * 31 + c.charCodeAt(0), 7) % 2_147_483_647)
