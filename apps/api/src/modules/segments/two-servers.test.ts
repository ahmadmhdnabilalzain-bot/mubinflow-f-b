import {
  bakeryApi,
  canteenApi,
  containersApi,
  groupsApi,
  hotelApi,
  identityApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { createTwoServers, everything, until } from '../../../test/two-servers.ts'

const id = () => crypto.randomUUID()
let servers: Awaited<ReturnType<typeof createTwoServers>>
/** A till talking to the server in the venue. */
let till: Client
let mallId: string
const account = id()
const dough = id()
const spot = id()
beforeAll(async () => {
  servers = await createTwoServers({ venueTypes: ['hotel_outlet', 'canteen', 'bakery'] })
  const { company, menu } = servers
  await giveTrn(company)
  mallId = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Kitchen', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
  ).id
  await company.owner.call(hotelApi.saveSettings, { body: { provider: 'test' } })
  await company.owner.call(hotelApi.saveSpot, {
    params: { id: spot },
    body: { name: 'A1', kind: 'sunbed', col: 1, row: 1, menuItemId: menu.items.latte },
  })
  await company.owner.call(canteenApi.saveAccount, {
    params: { id: account },
    body: { name: 'Ravi', code: 'E7', kind: 'prepaid' },
  })
  await company.owner.call(groupsApi.setKitchen, { body: { kitchenBranchId: mallId } })
  await company.owner.call(groupsApi.saveItem, {
    params: { id: dough },
    body: { name: 'Dough', unit: 'kg', transferPriceFils: 900 },
  })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 40_000)
afterAll(() => servers.close())

describe('the packs with a server in the venue', () => {
  it('works through an evening with the line down and catches up', async () => {
    const { company, menu, cloud, venue } = servers
    await servers.unplug()
    await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })

    const booked = await till.call(hotelApi.book, {
      params: { id: id() },
      body: { spotId: spot, day: '2027-01-01', name: 'Sara', persons: 2 },
    })
    const due = async (checkId: string) =>
      (await till.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
    await till.call(paymentsApi.pay, {
      params: { id: booked.checkId as string },
      body: { paymentId: id(), method: 'cash', amountFils: await due(booked.checkId as string) },
    })

    const room = await counterOrder(till, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await till.call(hotelApi.chargeRoom, {
      params: { id: room.checkId },
      body: { paymentId: id(), room: '104', guestName: 'S. Rao', amountFils: room.totalFils },
    })

    await till.call(canteenApi.topUp, {
      params: { id: account },
      body: { paymentId: id(), method: 'cash', amountFils: 10_000 },
    })
    const meal = await counterOrder(till, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await till.call(canteenApi.payMeal, {
      params: { id: meal.checkId },
      body: { paymentId: id(), accountId: account },
    })

    await till.call(bakeryApi.takeOrder, {
      params: { id: id() },
      body: { dueDay: '2027-01-02', name: 'Mariam', lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
    })
    await till.call(groupsApi.order, {
      params: { id: id() },
      body: { needDay: '2027-01-02', lines: [{ itemId: dough, qty: 5_000 }] },
    })
    await venue.drainEvents()

    servers.cable.plugIn()
    await servers.settled()
    await until('both to agree', async () => {
      await cloud.drainEvents()
      const [a, b] = await Promise.all([everything(cloud, company), everything(venue, company)])
      return [
        'segments.spot_booking',
        'segments.room_posting',
        'segments.meal_movement',
        'segments.cake_order',
        'segments.internal_order',
      ].every((table) => a[table]?.length && JSON.stringify(a[table]) === JSON.stringify(b[table]))
    })

    // The kitchen, which has no server of its own, sends in the cloud what the venue asked for.
    const kitchen = new Client(cloud.app, {
      token: company.owner.token as string,
      branchId: mallId,
      companyId: company.companyId,
    })
    const [order] = await kitchen.call(groupsApi.orders, { query: {} })
    await kitchen.call(groupsApi.send, { params: { id: order?.id as string }, body: {} })
    await until('the venue to see it on its way', async () => {
      const [row] = await till.call(groupsApi.orders, { query: {} })
      return row?.status === 'sent'
    })

    await until('the cloud to have the books', async () => {
      await cloud.drainEvents()
      const b = await books(company, '2027-01-01')
      return b['Owed by account customers'] === room.totalFils
    })
    const day = await company.owner.call(hotelApi.beachDay, { query: { day: '2027-01-01' } })
    expect(day.bookings).toMatchObject([{ name: 'Sara', paid: true }])
    expect(Object.values(await books(company, '2027-01-01')).reduce((s, x) => s + x, 0)).toBe(0)
  }, 60_000)
})

describe('trays and pots with a server in the venue', () => {
  it('are lent and taken back with the line down, and the cloud then knows', async () => {
    const { company } = servers
    const tray = id()
    const loan = id()
    await servers.unplug()
    await till.call(containersApi.save, {
      params: { id: tray },
      body: { name: 'Tray', depositFils: 5_000, owned: 4 },
    })
    await till.call(containersApi.lend, {
      params: { id: loan },
      body: { containerId: tray, qty: 2, holderName: 'Umm Ali' },
    })
    await till.call(containersApi.takeBack, { params: { id: loan }, body: { returnId: id(), back: 1 } })
    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to know who has the tray', async () => {
      await servers.cloud.drainEvents()
      const board = await company.owner.call(containersApi.board)
      return board.loans[0]?.outstanding === 1 && board.containers[0]?.out === 1
    })
  })
})
