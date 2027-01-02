import { guestsApi, identityApi, inboxApi, paymentsApi, giftPublicApi as shop } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subscribeApp } from '../../src/modules/guests/application/app-offers.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'
import { seedMenu } from '../menu-fixture.ts'
import { counterOrder, giveTrn, useTestGateway } from '../payments-fixture.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  // The sender of gift card messages plugs in when the server starts.
  await t.app.startBackground()
  company = await t.company()
  await giveTrn(company)
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()

describe('a gift card whose money the card company takes back', () => {
  it('is held, and works again only if the case is won', async () => {
    const owner = company.owner
    const menu = await seedMenu(t, company)
    const paymentId = id()
    const card = await owner.call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 10_000 } })
    const account = await owner.call(paymentsApi.giftCard, { body: { code: card.code } })
    expect(account.balanceFils).toBe(10_000)
    // The same card, as one sold by card at the till.
    await t.as(company, (ctx) =>
      ctx.tx
        .insertInto('payments.payment')
        .values({
          id: paymentId,
          companyId: ctx.companyId,
          branchId: company.branchId,
          purpose: 'gift_card',
          method: 'card',
          amountFils: 10_000,
          referenceId: card.id,
          businessDay: '2027-01-01',
          takenAt: ctx.now.toISOString(),
        })
        .execute(),
    )
    const record = async () => {
      const chargebackId = id()
      await owner.call(paymentsApi.recordChargeback, {
        params: { id: chargebackId },
        body: {
          paymentId,
          amountFils: 10_000,
          feeFils: 0,
          receivedOn: '2027-01-01',
          reason: 'Stolen card',
          moneyTaken: true,
        },
      })
      return chargebackId
    }
    const first = await record()
    const bill = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1000 }])
    const pay = () =>
      owner.call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: { paymentId: id(), method: 'gift_card', amountFils: bill.totalFils, code: card.code },
      })
    await expect(pay()).rejects.toMatchObject({ code: 'card_on_hold' })
    await owner.call(paymentsApi.closeChargeback, { params: { id: first }, body: { result: 'won' } })
    await pay()
  })

  it('is not settled from a till after a PIN', async () => {
    const manager = await t.person(company, 'manager', { pin: '8421' })
    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Till', kind: 'till' },
      branchId: company.branchId,
    })
    const till = new Client(t.app, { branchId: company.branchId })
    till.deviceToken = (await till.call(identityApi.pairDevice, { body: { code: pairingCode } })).deviceToken
    till.token = (
      await till.call(identityApi.pinLogin, { body: { userId: manager.userId, pin: '8421' } })
    ).token
    await expect(till.call(paymentsApi.chargebacks)).rejects.toMatchObject({ status: 403 })
    await manager.call(paymentsApi.chargebacks)
  })
})

describe('a gift order', () => {
  it('cannot be taken to another number through another branch', async () => {
    const shopCompany = await t.company()
    await giveTrn(shopCompany)
    await useTestGateway(shopCompany)
    const { owner } = shopCompany
    const other = (
      await owner.call(identityApi.createBranch, {
        body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
      })
    ).id
    for (const branchId of [shopCompany.branchId, other]) {
      await owner.call(inboxApi.saveAccount, {
        params: { branchId },
        body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
      })
      await owner.call(paymentsApi.saveGiftPage, { body: { online: true }, branchId })
    }
    const order = {
      requestId: id(),
      amountFils: 10_000,
      buyerName: 'Sara',
      buyerPhone: '0501111222',
      friendName: 'Omar',
      friendPhone: '0505111333',
      note: '',
      language: 'en' as const,
    }
    await t.anonymous().call(shop.buy, { params: { branchId: shopCompany.branchId }, body: order })
    await expect(
      t.anonymous().call(shop.buy, {
        params: { branchId: other },
        body: { ...order, buyerPhone: '0509999999', friendPhone: '0507777777' },
      }),
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('phones that asked for offers', () => {
  it('are no more than five for one guest', async () => {
    const guest = await company.owner.call(guestsApi.create, {
      body: { name: 'Mona', phones: ['0501234567'] },
    })
    for (let i = 0; i < 8; i++) {
      t.clock.advance({ seconds: 1 })
      await t.as(company, (ctx) =>
        subscribeApp(
          ctx.inBranch(company.branchId),
          guest.id,
          {
            endpoint: `https://push.example.com/${i}`,
            keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
            path: '/',
          },
          'en',
        ),
      )
    }
    const kept = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('guests.appSubscription').select('id').where('guestId', '=', guest.id).execute(),
    )
    expect(kept).toHaveLength(5)
  })
})
