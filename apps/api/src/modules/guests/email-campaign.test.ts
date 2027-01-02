import { guestsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { saveMailAccount } from '../../platform/mail/account.ts'
import { failNextTestEmail, testMail } from '../../platform/mail/sender.ts'
import { deliverCampaignEmails } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('a campaign by email', () => {
  it('waits for a mail account, then goes out once with a way to stop it', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    for (const name of ['Sara', 'Omar']) {
      const { id } = await company.owner.call(guestsApi.create, {
        body: {
          name,
          phones: [name === 'Sara' ? '0501230001' : '0501230002'],
          email: `${name.toLowerCase()}@guest.test`,
        },
      })
      await company.owner.call(guestsApi.setMarketing, { params: { id }, body: { channels: ['email'] } })
    }
    await company.owner.call(guestsApi.saveMarketingSettings, {
      body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
    })
    await company.owner.call(guestsApi.createCampaign, {
      body: {
        name: 'Soup week',
        audience: { ready: 'all' },
        channel: 'email',
        messageEn: 'Soup week is on.',
        messageAr: 'أسبوع الشوربة.',
        sendAt: t.clock.now().toISOString(),
      },
    })
    await t.app.worker.runDueSchedules()
    const campaign = async () => (await company.owner.call(guestsApi.campaigns)).items[0]

    // Nothing connected: the messages wait rather than fail.
    const before = testMail.length
    await deliverCampaignEmails(t.app.services)
    expect(await campaign()).toMatchObject({ recipients: 2, sent: 0 })
    expect(testMail.length).toBe(before)

    await t.as(company, (ctx) =>
      saveMailAccount(ctx, {
        provider: 'test',
        url: '',
        fromAddress: 'hello@palm.test',
        fromName: 'Palm',
        token: '',
      }),
    )
    failNextTestEmail()
    await deliverCampaignEmails(t.app.services)
    await deliverCampaignEmails(t.app.services)
    const sent = testMail.slice(before)
    // One was refused by the service and is not tried again; the other went once.
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toMatch(/@guest\.test$/)
    expect(sent[0]?.text).toContain('Soup week is on.')
    expect(sent[0]?.text).toContain('/unsubscribe/')
    expect(await campaign()).toMatchObject({ recipients: 2, sent: 1 })
  })
})
