import { createHmac } from 'node:crypto'
import { channelsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appInput,
  deliver,
  margherita,
  orderMessage,
  registerForVat,
  seedApp,
} from '../../../test/channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { defaultChoice } from '../../platform/notices/choices.ts'

/** Wrong prices, orders nobody answers, what the app's names mean, and complaints (7.9.3, 7.9.4, 7.9.6). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let app: { id: string; secret: string }

const failsWith = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code })

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  app = await seedApp(company)
})

const auto = (changes: Record<string, unknown> = {}) =>
  company.owner.call(channelsApi.saveApp, {
    params: { id: app.id },
    body: appInput({ rules: { ...appInput().rules, autoAccept: true, ...changes } }),
  })
const arrive = async (ref: string, line = margherita(menu)) => {
  expect(await deliver(t, app, orderMessage(t.clock.now(), ref, [line]))).toBe(200)
  await t.drainEvents()
}
const queue = () => company.owner.call(channelsApi.queue)
const cheap = () => {
  const line = margherita(menu)
  return { ...line, unitFils: line.unitFils - 500 }
}

describe('a price that is not ours', () => {
  it('is not accepted by itself', async () => {
    await auto()
    await arrive('P1', cheap())
    expect((await queue()).waiting[0]?.problems).toContain('price_differs')
  })

  it('goes through where the venue says app prices may differ', async () => {
    await auto({ autoHoldPrices: false })
    await arrive('P2', cheap())
    expect((await queue()).active[0]?.state).toBe('accepted')
  })
})

describe('an order nobody answers', () => {
  it('is raised again, louder, and also by message', async () => {
    await arrive('E1')
    const kinds = () =>
      t.as(company, async (ctx) =>
        (
          await ctx.tx
            .selectFrom('platform.notification')
            .select('kind')
            .where('kind', 'in', ['channels.order_unanswered', 'channels.order_escalated'])
            .orderBy('createdAt')
            .execute()
        ).map((r) => r.kind),
      )
    t.clock.advance({ minutes: 3 })
    await t.app.worker.runDueSchedules()
    expect(await kinds()).toEqual(['channels.order_unanswered'])
    t.clock.advance({ minutes: 3 })
    await t.app.worker.runDueSchedules()
    t.clock.advance({ minutes: 3 })
    await t.app.worker.runDueSchedules()
    expect(await kinds()).toEqual(['channels.order_unanswered', 'channels.order_escalated'])
    expect(defaultChoice('channels.order_escalated')).toMatchObject({ push: true, whatsapp: true })
    expect(defaultChoice('channels.order_unanswered').whatsapp).toBe(false)
  })
})

describe('what the app calls our dishes', () => {
  it('lists every name that was matched, and the dish it means', async () => {
    await arrive('M1', { sku: 'TLB-77', name: 'Pizza Margarita (M)', unitFils: 4_500 })
    await company.owner.call(channelsApi.match, {
      params: { id: app.id },
      body: { externalId: 'TLB-77', menuItemId: menu.items.margherita },
    })
    const view = await company.owner.call(channelsApi.menu, { params: { id: app.id } })
    expect(view.matches).toEqual([
      {
        externalId: 'TLB-77',
        name: 'Pizza Margarita (M)',
        menuItemId: menu.items.margherita,
        dish: 'Margherita',
      },
    ])
    expect(view.unmatched).toEqual([])
  })
})

describe('a complaint outside a statement', () => {
  it('is logged with what was wrong and followed to its end', async () => {
    const id = newId()
    const save = (state: 'open' | 'sent' | 'won' | 'lost') =>
      company.owner.call(channelsApi.saveComplaint, {
        params: { id },
        body: {
          appId: app.id,
          code: 'A100',
          what: 'Guest says the drink was missing',
          amountFils: 1_500,
          fileId: null,
          state,
        },
      })
    await save('open')
    await save('sent')
    await save('won')
    expect(await company.owner.call(channelsApi.complaints, {})).toMatchObject([
      { id, code: 'A100', amountFils: 1_500, state: 'won', appName: expect.any(String) },
    ])
    const other = await t.company()
    expect(await other.owner.call(channelsApi.complaints, {})).toEqual([])
  })
})

describe('connecting an app through a middleman', () => {
  const keys = {
    clientId: 'client',
    clientSecret: 'secret-token',
    accountId: 'acc1',
    locationId: 'loc1',
    webhookSecret: 'hook-secret',
  }
  const save = (id: string, changes: Record<string, unknown>) =>
    company.owner.call(channelsApi.saveApp, {
      params: { id },
      body: appInput({ mode: 'connected', name: 'Deliverect', ...changes }),
    })

  it('asks for everything, keeps the secrets sealed and takes in a signed order', async () => {
    const id = newId()
    await failsWith(save(id, {}), 'app_not_ready')
    await failsWith(save(id, { connector: 'talabat' }), 'app_not_ready')
    await failsWith(save(id, { connector: 'deliverect', fields: { clientId: 'x' } }), 'connection_incomplete')
    await save(id, { connector: 'deliverect', fields: keys })
    const listed = await company.owner.call(channelsApi.apps)
    const saved = listed.apps.find((a) => a.id === id)
    expect(saved).toMatchObject({
      connector: 'deliverect',
      values: { environment: 'production', locationId: 'loc1' },
      saved: ['clientSecret', 'webhookSecret'],
      webhookPath: `/api/channels/webhook/${id}`,
    })
    expect(listed.companies.map((c) => c.id)).toContain('deliverect')
    const rows = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('channels.appConnection').selectAll().execute(),
    )
    expect(JSON.stringify([listed, rows])).not.toContain('secret-token')
    // Secrets left empty stay.
    await save(id, { connector: 'deliverect', fields: {} })

    const body = JSON.stringify({
      _id: 'D1',
      channelOrderDisplayId: 'TB-1',
      items: [{ plu: menu.items.margherita, name: 'Margherita', quantity: 1, price: 4500 }],
    })
    const call = (secret: string) =>
      t.app.http.inject({
        method: 'POST',
        url: `/api/channels/webhook/${id}`,
        headers: {
          'content-type': 'application/json',
          'x-deliverect-signature': createHmac('sha256', secret).update(body).digest('hex'),
        },
        payload: body,
      })
    expect((await call('wrong')).statusCode).toBe(401)
    expect((await call('hook-secret')).statusCode).toBe(200)
    expect((await queue()).waiting).toEqual([expect.objectContaining({ code: 'TB-1', totalFils: 4_500 })])
  })
})
