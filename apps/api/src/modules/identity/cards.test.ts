import { identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Cards and wristbands sign people in on a till. They never stand in for a manager's PIN. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let till: Client
let manager: Awaited<ReturnType<TestApp['person']>>
let waiter: Awaited<ReturnType<TestApp['person']>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  manager = await t.person(company, 'manager', { name: 'Mona', pin: '7351' })
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Till', kind: 'till' },
  })
  till = new Client(t.app)
  till.deviceToken = (await till.call(identityApi.pairDevice, { body: { code: pairingCode } })).deviceToken
  till.branchId = company.branchId
})
afterAll(() => t.close())

const give = (userId: string, code: string) =>
  company.owner.call(identityApi.addCard, { params: { id: userId }, body: { code, label: 'Card 1' } })

async function tap(code: string) {
  const screen = new Client(t.app, { deviceToken: till.deviceToken ?? '', branchId: company.branchId })
  screen.token = (await screen.call(identityApi.cardLogin, { body: { code } })).token
  return screen
}

describe('signing in with a card', () => {
  it('signs in the owner of the card, however the reader writes it', async () => {
    await give(waiter.userId, '04A2B3C4')
    const screen = await tap('04:a2:b3:c4')
    expect((await screen.call(identityApi.me)).user.name).toBe('Sara')
    await expect(tap('99999999')).rejects.toMatchObject({ code: 'unknown_card' })
    await expect(give(manager.userId, '04a2b3c4')).rejects.toMatchObject({ code: 'card_taken' })
  })

  it('is not a way for a manager to become the owner', async () => {
    const office = await t.person(company, 'manager', { branchId: company.branchId })
    const owner = (await company.owner.call(identityApi.me)).user.id
    await expect(
      office.call(identityApi.addCard, { params: { id: owner }, body: { code: 'MINE-1234', label: 'Card' } }),
    ).rejects.toMatchObject({ code: 'owner_only' })
    const card = await give(owner, 'OWNER-CARD')
    await expect(office.call(identityApi.removeCard, { params: { id: card.id } })).rejects.toMatchObject({
      code: 'owner_only',
    })
  })

  it('stops with the card or with the person', async () => {
    const card = await give(waiter.userId, 'BAND-0001')
    const signedIn = await tap('BAND-0001')
    await company.owner.call(identityApi.removeCard, { params: { id: card.id } })
    // Whoever picked the band up and is signed in with it goes too.
    await expect(signedIn.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    await expect(tap('BAND-0001')).rejects.toMatchObject({ code: 'unknown_card' })
  })

  it('does not approve a manager’s act: that takes the PIN', async () => {
    await give(manager.userId, '11223344')
    const onTill = await tap('11223344')
    const me = await onTill.call(identityApi.me)
    const held = [...me.permissions, ...Object.values(me.branchPermissions).flat()]
    expect(held).toContain('ordering.take_orders')
    // A manager holds these with a PIN or a password, not with a card.
    expect(held).not.toContain('ordering.void_sent')
    const order = await onTill.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await onTill.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    await expect(
      onTill.call(orderingApi.cancelOrder, { params: { id: order.id }, body: { reason: 'Left' } }),
    ).rejects.toMatchObject({ status: 403 })
    // The card's number is no PIN.
    await expect(
      onTill.call(identityApi.approve, { body: { pin: '11223344', permission: 'ordering.void_sent' } }),
    ).rejects.toMatchObject({ status: expect.any(Number) })
    const { approvalToken } = await onTill.call(identityApi.approve, {
      body: { pin: '7351', permission: 'ordering.void_sent' },
    })
    expect(approvalToken).toBeTruthy()
  })
})
