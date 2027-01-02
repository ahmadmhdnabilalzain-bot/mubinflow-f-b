import { customersApi, identityApi, inboxApi, purchasingApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { operatorOwner, type StaffClient } from '../../../test/operator-fixture.ts'
import { failNextTestEmail, testMail } from '../../platform/mail/sender.ts'
import { deliverOutbox } from '../inbox/index.ts'
import { testOutbox } from '../inbox/infrastructure/providers.ts'
import { stageOf } from './domain/reminder.ts'

describe('when a reminder is due', () => {
  const warning = { code: 'trial_ends' as const, on: '2027-03-10' }
  it('is a week ahead, and again the day before', () => {
    expect(stageOf(warning, '2027-03-02')).toBeNull()
    expect(stageOf(warning, '2027-03-03')).toBe('week')
    expect(stageOf(warning, '2027-03-08')).toBe('week')
    expect(stageOf(warning, '2027-03-09')).toBe('day')
    expect(stageOf(warning, '2027-03-11')).toBeNull()
    expect(stageOf({ code: 'no_licence', on: '2027-03-03' }, '2027-03-03')).toBeNull()
  })
})

describe('reminders about the subscription', () => {
  let t: TestApp
  let seller: StaffClient
  let customer: TestCompany
  const OWNER = 'owner2@example.com'
  const mails = () => testMail.filter((m) => m.to === OWNER)
  const messages = () => testOutbox.filter((m) => m.to === '+971501234567')

  const morning = async (date: string) => {
    t.clock.set(`${date}T06:00:00Z`)
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    await deliverOutbox(t.app.services)
  }
  let firstDay: string

  beforeAll(async () => {
    t = await createTestApp()
    seller = await operatorOwner(t)
    await t.company()
    await seller.call(customersApi.saveSellerBusiness, {
      body: {
        companyName: 'MubinFlow',
        legalName: 'MubinFlow LLC',
        trn: '100123456700003',
        address: 'Office 1, Dubai',
        emirate: 'DXB',
        trialDays: 30,
        pausePercent: 25,
        supportPhone: '+971 4 000 0000',
      },
    })
    customer = await t.company()
    await t.drainEvents()
    const me = await customer.owner.call(identityApi.me)
    await customer.owner.call(identityApi.updateUser, {
      params: { id: me.user.id },
      body: {
        name: 'Owner',
        email: OWNER,
        phone: '+971501234567',
        roles: [{ branchId: null, builtinRole: 'owner', roleId: null }],
      },
    })
    // The seller will connect its email and its WhatsApp number in its own books, like any company.
    await seller.call(customersApi.saveBooksLogin, {
      body: { email: 'books@mubinflow.example.com', password: 'books password 2026' },
    })
    firstDay = t.clock.now().toISOString().slice(0, 10)
    testMail.length = 0
    testOutbox.length = 0
  })
  afterAll(() => t.close())

  it('writes from the seller’s books a week before the trial ends, once', async () => {
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: 'books@mubinflow.example.com', password: 'books password 2026' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const books = new Client(t.app, { token: login.token })
    const me = await books.call(identityApi.me)
    books.branchId = me.branches[0]?.id
    await books.call(purchasingApi.saveSending, {
      body: { provider: 'test', fromAddress: 'billing@mubinflow.example.com', fromName: 'MubinFlow' },
    })
    await books.call(inboxApi.saveAccount, {
      params: { branchId: books.branchId ?? '' },
      body: { channel: 'whatsapp', provider: 'test', appSecret: 'meta-app-secret', phoneNumberId: '1555' },
    })

    // The trial is 30 days: nothing two weeks before its end, one message a week before.
    await morning(addDays(firstDay, 17))
    expect(mails()).toHaveLength(0)
    await morning(addDays(firstDay, 25))
    expect(mails()).toEqual([
      expect.objectContaining({
        from: 'billing@mubinflow.example.com',
        subject: expect.stringContaining('Your free trial ends on'),
        text: expect.stringContaining('/settings/subscription'),
      }),
    ])
    expect(messages().map((m) => m.text)).toEqual([expect.stringContaining('Your free trial ends on')])
    await morning(addDays(firstDay, 26))
    expect(mails()).toHaveLength(1)
    expect(messages()).toHaveLength(1)
  })

  it('tries the email again when the service refused it, without a second WhatsApp', async () => {
    failNextTestEmail()
    const before = { mails: mails().length, messages: messages().length }
    // The day before the free days end.
    // The failed handler stops the queue in a test, and is due again later.
    await expect(morning(addDays(firstDay, 30))).rejects.toThrow('email service refused')
    expect(mails()).toHaveLength(before.mails)
    t.clock.advance({ minutes: 90 })
    await t.drainEvents()
    await deliverOutbox(t.app.services)
    expect(mails()).toHaveLength(before.mails + 1)
    expect(messages()).toHaveLength(before.messages + 1)
  })
})
