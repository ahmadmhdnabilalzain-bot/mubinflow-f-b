import { guestOrderingApi, orderingApi, roundApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
const NOW = '2027-01-01T04:00:00Z'
const PICKUP = '2027-01-01T06:00:00.000Z'
const CLOSES = '2027-01-01T04:45:00.000Z'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set(NOW)
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await shop({ rounds: true })
})

async function shop(over: { rounds: boolean }) {
  const { paused: _, busy: __, url: ___, ...settings } = await company.owner.call(guestOrderingApi.getShop)
  await company.owner.call(guestOrderingApi.saveShop, {
    body: { ...settings, enabled: true, pickup: true, ...over },
  })
}

const branch = () => ({ branchId: company.branchId })
const anyone = () => t.anonymous()
const tokenOf = (url: string) => new URL(url).searchParams.get('join') ?? ''

async function start(pays: 'each' | 'host', over: { pickupAt?: string; closesAt?: string } = {}) {
  const { hostToken } = await anyone().call(roundApi.start, {
    params: branch(),
    body: {
      requestId: crypto.randomUUID(),
      name: 'Ali',
      phone: '0501234567',
      pickupAt: PICKUP,
      closesAt: CLOSES,
      pays,
      language: 'en',
      ...over,
    },
  })
  const view = () => anyone().call(roundApi.host, { params: { ...branch(), token: hostToken } })
  return { hostToken, view, join: tokenOf((await view()).joinUrl) }
}

/** A latte needs a milk: the menu's usual one. */
async function latte(join: string) {
  const seen = await anyone().call(roundApi.join, { params: { ...branch(), token: join }, query: {} })
  const item = seen.items.find((i) => i.id === menu.items.latte)
  const options = (item?.groups ?? []).filter((g) => g.min > 0).map((g) => g.options[0]?.id ?? '')
  return { menuItemId: menu.items.latte, qty: 1, options }
}

async function choose(join: string, name: string, requestId = crypto.randomUUID()) {
  const body = { requestId, name, lines: [await latte(join)] }
  const { payUrl } = await anyone().call(roundApi.choose, { params: { ...branch(), token: join }, body })
  return { payUrl, requestId }
}

const tickets = async () => (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets
const board = async () => (await company.owner.call(orderingApi.board)).orders

describe('office round where each pays their own', () => {
  it('makes an order for each, named for the bag, and the kitchen hears only of the paid ones', async () => {
    const round = await start('each')
    const sara = await choose(round.join, 'Sara')
    await choose(round.join, 'Omar')
    expect((await board()).map((o) => o.customerName).sort()).toEqual(['Omar · Ali', 'Sara · Ali'])
    await payOnline(t, sara.payUrl as string)
    await t.drainEvents()
    expect((await round.view()).picks.map((p) => [p.name, p.state])).toEqual([
      ['Sara', 'paid'],
      ['Omar', 'to_pay'],
    ])
    // Only Sara's is on the kitchen screen, ahead of the pick-up.
    t.clock.set('2027-01-01T05:50:00Z')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect((await tickets()).map((ticket) => ticket.orderNumber)).toHaveLength(1)
  })

  it('takes the same choice sent twice as one', async () => {
    const round = await start('each')
    const id = crypto.randomUUID()
    const first = await choose(round.join, 'Sara', id)
    const again = await choose(round.join, 'Sara', id)
    expect(again.payUrl).toBe(first.payUrl)
    expect(await board()).toHaveLength(1)
  })

  it('takes nobody after it closes', async () => {
    const round = await start('each')
    const line = await latte(round.join)
    t.clock.set('2027-01-01T04:46:00Z')
    await expect(
      anyone().call(roundApi.choose, {
        params: { ...branch(), token: round.join },
        body: { requestId: crypto.randomUUID(), name: 'Late', lines: [line] },
      }),
    ).rejects.toMatchObject({ code: 'round_closed' })
  })
})

describe('office round the host pays', () => {
  it('waits, then is one order with a name on every line', async () => {
    const round = await start('host')
    expect((await choose(round.join, 'Sara')).payUrl).toBeNull()
    await choose(round.join, 'Omar')
    expect(await board()).toHaveLength(0)
    const pay = () => anyone().call(roundApi.payAll, { params: { ...branch(), token: round.hostToken } })
    const { payUrl } = await pay()
    expect((await pay()).payUrl).toBe(payUrl)
    await payOnline(t, payUrl)
    await t.drainEvents()
    const view = await round.view()
    expect(view).toMatchObject({ paid: true, open: false })
    expect(view.picks.map((p) => p.state)).toEqual(['paid', 'paid'])
    const [order] = await board()
    const full = await company.owner.call(orderingApi.order, { params: { id: order?.id ?? '' } })
    expect(full.lines.map((l) => l.note).sort()).toEqual(['Omar', 'Sara'])
  })
})

describe('office round, kept honest', () => {
  it('needs time for the kitchen between the last choice and the pick-up', async () => {
    await expect(start('each', { closesAt: '2027-01-01T05:55:00.000Z' })).rejects.toMatchObject({
      code: 'round_closes_late',
    })
  })

  it('shows a colleague nothing of anybody else, and opens nothing for a made-up link', async () => {
    const round = await start('each')
    await choose(round.join, 'Sara')
    const seen = await anyone().call(roundApi.join, { params: { ...branch(), token: round.join }, query: {} })
    expect(seen.mine).toBeNull()
    // The colleagues' link does not open the host's view.
    await expect(
      anyone().call(roundApi.host, { params: { ...branch(), token: round.join } }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })

  it('is not offered until the venue switches it on', async () => {
    await shop({ rounds: false })
    await expect(anyone().call(roundApi.offer, { params: branch() })).rejects.toMatchObject({
      code: 'not_found',
    })
  })
})
