import { complianceApi, orderingApi } from '@mubinflow/contracts'
import { ramadanToConfirm } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eventReadiness, ramadanStop } from '../src/modules/compliance/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const settings = (c: TestCompany, ramadan: object) =>
  c.owner.call(complianceApi.saveServing, { body: { ramadan } as never })

describe('Ramadan', () => {
  it('asks for the circular from some weeks before', () => {
    expect(ramadanToConfirm('2026-12-01')).toBeUndefined()
    expect(ramadanToConfirm('2027-01-01')?.validFrom).toBe('2027-02-08')
  })

  it('stops daytime dine-in in Sharjah once the dates are typed, and takeaway without the permit', async () => {
    t.clock.set('2027-02-10T12:00:00+04:00')
    const company = await t.company({ emirate: 'SHJ' })
    const menu = await seedMenu(t, company)
    const sell = async (channel: 'takeaway' | 'counter') => {
      const order = await company.owner.call(orderingApi.openOrder, { body: { channel, tableIds: [] } })
      return company.owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [{ menuItemId: menu.items.latte ?? '', qty: 1_000, options: [] }], send: false },
      })
    }
    // Nothing typed, nothing stopped.
    await sell('counter')
    await settings(company, {
      from: '2027-02-08',
      to: '2027-03-09',
      dineInClosedFrom: '05:30',
      dineInClosedTo: '18:00',
    })
    await expect(sell('counter')).rejects.toMatchObject({ code: 'ramadan_dine_in' })
    await expect(sell('takeaway')).rejects.toMatchObject({ code: 'ramadan_permit' })
    // The online shop and the telephone sell food to take away: the permit covers them, they are not dine-in.
    for (const channel of ['web', 'phone'] as const) {
      const stop = await t.as(company, (ctx) => ramadanStop(ctx, { channel, at: ctx.now }))
      expect(stop, channel).toBe('ramadan_permit')
    }
  })

  it('stops a DJ night in Dubai when the circular says so', async () => {
    t.clock.set('2027-01-20T12:00:00+04:00')
    const company = await t.company({ venueTypes: ['nightclub'] })
    const ready = () => t.as(company, (ctx) => eventReadiness(ctx, { date: '2027-02-12' }))
    const keys = async () => (await ready()).needed.map((n) => n.ruleKey)
    expect(await keys()).not.toContain('entertainment_ramadan')
    await settings(company, { from: '2027-02-08', to: '2027-03-09', noLiveMusic: true })
    expect(await keys()).toContain('entertainment_ramadan')
  })
})
