import { catalogApi, channelsApi, identityApi, libraryApi, orderingApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appInput,
  deliver,
  latte,
  margherita,
  orderMessage,
  registerForVat,
  seedApp,
} from '../../../test/channels-fixture.ts'
import { ApiError, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { runAiJobs } from '../../platform/ai/ask.ts'
import { setImageFetch } from '../catalog/infrastructure/image-maker.ts'
import { pictureStandIn } from '../catalog/infrastructure/image-stand-in.ts'
import { testApp } from './infrastructure/apps.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let app: { id: string; secret: string }

beforeAll(async () => {
  const plain = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#763' } })
    .png()
    .toBuffer()
  setImageFetch(pictureStandIn((asked) => ({ pictures: Array(asked.count).fill(plain) })).fetcher)
  t = await createTestApp({
    env: {
      MF_AI_GEMINI_KEY: 'test-key',
      MF_AI_IMAGE_MODELS: '{"gemini":"banana-test"}',
      MF_AI_PRICES: '{"banana-test":{"input":0,"output":0,"image":0.1}}',
    },
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T15:00:00Z')
  testApp.down = false
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  app = await seedApp(company)
})

const queue = () => company.owner.call(channelsApi.queue)
const arrive = async (ref: string, lines = [margherita(menu)], changes: Record<string, unknown> = {}) => {
  expect(await deliver(t, app, orderMessage(t.clock.now(), ref, lines, changes))).toBe(200)
  await t.drainEvents()
}
const only = async (list: 'waiting' | 'active' | 'recent') => {
  const orders = (await queue())[list]
  expect(orders).toHaveLength(1)
  return orders[0] as (typeof orders)[number]
}
const failsWith = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toSatisfy((e) => e instanceof ApiError && e.code === code)
const replies = () =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('channels.reply').select(['kind', 'ref', 'sentAt']).orderBy('queuedAt').execute(),
  )
const count = (table: 'ordering.guestOrder' | 'tax.invoice' | 'channels.appOrder') =>
  t.as(company, async (ctx) => (await ctx.tx.selectFrom(table).select('id').execute()).length)

describe('an order from an app', () => {
  it('waits, goes to the kitchen when accepted, and is a sale once ready', async () => {
    await arrive('A100', [margherita(menu, 2), latte(menu)])
    const waiting = await only('waiting')
    expect(waiting).toMatchObject({ code: 'A100', totalFils: 11_000, problems: [], invoiced: false })
    expect(await count('ordering.guestOrder')).toBe(0)

    const { order } = await company.owner.call(channelsApi.accept, { params: { id: waiting.id } })
    await t.drainEvents()
    expect(order.state).toBe('accepted')
    const board = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(board.tickets.length).toBeGreaterThan(0)
    expect(board.tickets.every((ticket) => ticket.orderNumber === order.orderNumber)).toBe(true)

    await company.owner.call(channelsApi.ready, { params: { id: waiting.id } })
    await t.drainEvents()
    const done = await only('active')
    expect(done).toMatchObject({ state: 'ready', invoiced: true, totalFils: 11_000 })
    expect((await replies()).map((r) => [r.kind, r.sentAt !== null])).toEqual([
      ['accept', true],
      ['ready', true],
    ])
  })

  it('is cooked and booked once however often and in whatever order the app calls', async () => {
    const message = orderMessage(t.clock.now(), 'A101', [margherita(menu)])
    const codes = await Promise.all([
      deliver(t, app, message),
      deliver(t, app, message),
      deliver(t, app, message),
    ])
    expect(codes).toEqual([200, 200, 200])
    const { id } = await only('waiting')
    const answers = await Promise.allSettled([
      company.owner.call(channelsApi.accept, { params: { id } }),
      company.owner.call(channelsApi.accept, { params: { id } }),
    ])
    expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(1)
    await deliver(t, app, message)
    await deliver(t, app, { type: 'picked_up', ref: 'A101' })
    await deliver(t, app, { type: 'picked_up', ref: 'A101' })
    await t.drainEvents()
    expect(await count('ordering.guestOrder')).toBe(1)
    expect(await count('tax.invoice')).toBe(1)
    expect((await only('recent')).state).toBe('handed_over')
  })

  it('is not cooked when the cancellation overtook it', async () => {
    await deliver(t, app, { type: 'cancel', ref: 'A102' })
    await arrive('A102')
    expect((await only('recent')).state).toBe('cancelled')
    expect(await count('ordering.guestOrder')).toBe(0)
  })

  it('is taken back when cancelled before the food left: voided, or credited when already invoiced', async () => {
    await arrive('A103')
    const first = await only('waiting')
    await company.owner.call(channelsApi.accept, { params: { id: first.id } })
    await deliver(t, app, { type: 'cancel', ref: 'A103' })
    await t.drainEvents()
    expect((await only('recent')).state).toBe('cancelled')
    expect(await count('tax.invoice')).toBe(0)

    await arrive('A104')
    const second = (await only('waiting')).id
    await company.owner.call(channelsApi.accept, { params: { id: second } })
    await company.owner.call(channelsApi.ready, { params: { id: second } })
    await t.drainEvents()
    await deliver(t, app, { type: 'cancel', ref: 'A104' })
    await t.drainEvents()
    // The invoice and its credit note.
    expect(await count('tax.invoice')).toBeGreaterThanOrEqual(1)
    expect((await queue()).recent.find((o) => o.code === 'A104')?.state).toBe('cancelled')
  })

  /** Accepted, food said to be ready: the sale is written. */
  const ready = async (ref: string, changes: Record<string, unknown> = {}) => {
    await arrive(ref, [margherita(menu)], changes)
    const { id } = await only('waiting')
    await company.owner.call(channelsApi.accept, { params: { id } })
    const { order } = await company.owner.call(channelsApi.ready, { params: { id } })
    await t.drainEvents()
    return order
  }
  const gone = async (orderId: string) => {
    const order = await company.owner.call(orderingApi.order, { params: { id: orderId } })
    expect(order.status).toBe('cancelled')
    const { tickets } = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(tickets.flatMap((x) => x.lines).filter((l) => !l.cancelled)).toEqual([])
    const { deliveries } = await company.owner.call(channelsApi.deliveries)
    expect(deliveries.map((d) => d.orderId)).not.toContain(orderId)
  }

  it('cancelled by the app after the food was ready leaves the kitchen, the packing and the riders', async () => {
    const order = await ready('A105', { ownDelivery: true, address: 'Marina, tower 2' })
    await deliver(t, app, { type: 'cancel', ref: 'A105' })
    await t.drainEvents()
    expect((await only('recent')).state).toBe('cancelled')
    await gone(order.orderId as string)
  })

  it('that is ready is cancelled by hand only with a reason and somebody who may give money back', async () => {
    const order = await ready('A106')
    const cashier = await t.person(company, 'cashier')
    const cancel = (who: typeof cashier, body: { made: boolean; reason?: string }, approval?: string) =>
      who.call(channelsApi.cancel, {
        params: { id: order.id },
        body,
        ...(approval ? { approval } : {}),
      })
    await failsWith(cancel(cashier, { made: true }), 'reason_needed')
    await failsWith(cancel(cashier, { made: true, reason: 'App called' }), 'forbidden')
    await t.person(company, 'manager', { pin: '246810' })
    const { approvalToken } = await cashier.call(identityApi.approve, {
      body: { pin: '246810', permission: 'payments.refund', branchId: company.branchId },
    })
    await cancel(cashier, { made: true, reason: 'App called' }, approvalToken)
    await t.drainEvents()
    await gone(order.orderId as string)
    const notes = await t.as(company, (ctx) => ctx.tx.selectFrom('tax.creditNote').select('reason').execute())
    expect(notes.map((n) => n.reason)).toEqual(['App called'])
  })

  it('that speaks of an allergy waits for somebody to read it', async () => {
    await arrive('A107', [margherita(menu)], { note: 'My son is allergic to nuts' })
    const order = await only('waiting')
    expect(order.problems).toContain('allergy')
    await failsWith(company.owner.call(channelsApi.accept, { params: { id: order.id } }), 'allergy_unread')
    const done = await company.owner.call(channelsApi.accept, {
      params: { id: order.id },
      body: { allergyRead: true },
    })
    expect(done.order.state).toBe('accepted')
  })

  it('for our own driver with no address waits until somebody types it in, then reaches the drivers', async () => {
    await arrive('A108', [margherita(menu)], { ownDelivery: true })
    const order = await only('waiting')
    expect(order.problems).toContain('no_address')
    await failsWith(company.owner.call(channelsApi.accept, { params: { id: order.id } }), 'address_needed')
    const { order: done } = await company.owner.call(channelsApi.accept, {
      params: { id: order.id },
      body: { address: 'Marina, tower 2' },
    })
    await t.drainEvents()
    const { deliveries } = await company.owner.call(channelsApi.deliveries)
    expect(deliveries.find((d) => d.orderId === done.orderId)?.address).toBe('Marina, tower 2')
  })

  it('typed in for our own driver needs the address', async () => {
    await failsWith(
      company.owner.call(channelsApi.typeOrder, {
        body: {
          appId: app.id,
          code: 'T9',
          lines: [{ menuItemId: menu.items.margherita, qty: 1, optionIds: [menu.options.Regular as string] }],
          ownDelivery: true,
        },
      }),
      'address_needed',
    )
  })

  it('that came late is not cooked by itself', async () => {
    await company.owner.call(channelsApi.saveApp, {
      params: { id: app.id },
      body: appInput({ rules: { ...appInput().rules, autoAccept: true } }),
    })
    const placed = new Date(t.clock.now().getTime() - 30 * 60_000)
    await deliver(t, app, orderMessage(placed, 'A105', [margherita(menu)]))
    await t.drainEvents()
    expect((await only('waiting')).problems).toContain('came_late')
  })

  it('goes straight to the kitchen within the limits, and waits outside them', async () => {
    await company.owner.call(channelsApi.saveApp, {
      params: { id: app.id },
      body: appInput({ rules: { ...appInput().rules, autoAccept: true, autoMaxFils: 10_000 } }),
    })
    await arrive('B1')
    expect((await only('active')).state).toBe('accepted')
    await arrive('B2', [margherita(menu, 3)])
    await arrive('B3', [latte(menu)], { note: 'Allergic to nuts' })
    expect((await queue()).waiting.map((o) => o.code).sort()).toEqual(['B2', 'B3'])
  })

  it('with an item we do not know waits until somebody says which dish it is', async () => {
    await arrive('C1', [{ sku: 'TLB-77', name: 'Pizza Margarita (M)', unitFils: 4_500 }])
    const order = await only('waiting')
    expect(order.problems).toContain('unknown_item')
    await failsWith(company.owner.call(channelsApi.accept, { params: { id: order.id } }), 'app_unknown_item')
    const view = await company.owner.call(channelsApi.menu, { params: { id: app.id } })
    expect(view.unmatched).toEqual([{ externalId: 'TLB-77', name: 'Pizza Margarita (M)' }])
    await company.owner.call(channelsApi.match, {
      params: { id: app.id },
      body: { externalId: 'TLB-77', menuItemId: menu.items.margherita },
    })
    const accepted = await company.owner.call(channelsApi.accept, { params: { id: order.id } })
    expect(accepted.order.state).toBe('accepted')
  })

  it('nobody reacts to is reported to a manager', async () => {
    await arrive('D1')
    t.clock.advance({ minutes: 3 })
    await t.app.worker.runDueSchedules()
    const notices = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('kind')
        .where('kind', '=', 'channels.order_unanswered')
        .execute(),
    )
    expect(notices).toHaveLength(1)
  })

  it('is refused when the signature is wrong, old or for another app', async () => {
    const message = orderMessage(t.clock.now(), 'E1', [margherita(menu)])
    expect(await deliver(t, app, message, { secret: 'not the secret' })).toBe(401)
    expect(await deliver(t, app, message, { at: new Date(t.clock.now().getTime() - 3600_000) })).toBe(401)
    expect(await deliver(t, { ...app, id: crypto.randomUUID() }, message)).toBe(404)
    expect(await deliver(t, app, { type: 'order', ref: 'E2' })).toBe(400)
    expect(await count('channels.appOrder')).toBe(0)
  })

  it('tells the app again later when the app does not answer', async () => {
    testApp.down = true
    await arrive('F1')
    const { id } = await only('waiting')
    await company.owner.call(channelsApi.accept, { params: { id } })
    await t.drainEvents()
    expect((await replies())[0]?.sentAt).toBeNull()
    testApp.down = false
    t.clock.advance({ minutes: 1 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect((await replies())[0]?.sentAt).not.toBeNull()
  })
})

describe('an order typed in from the tablet', () => {
  const typed = (code: string) =>
    company.owner.call(channelsApi.typeOrder, {
      body: { appId: app.id, code, lines: [{ menuItemId: menu.items.margherita, qty: 1 }] },
    })

  it('goes to the kitchen with the usual choices, and once only', async () => {
    const results = await Promise.allSettled([typed(' #7781 '), typed('7781')])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await failsWith(typed('7781'), 'app_order_exists')
    expect(await count('ordering.guestOrder')).toBe(1)
    expect((await only('active')).totalFils).toBe(4_500)
    expect(await replies()).toEqual([])
  })

  it('is not cooked again when the app’s own message arrives afterwards', async () => {
    await typed('7782')
    await deliver(t, app, orderMessage(t.clock.now(), 'ref-long-1', [margherita(menu)], { code: '7782' }))
    await t.drainEvents()
    expect(await count('ordering.guestOrder')).toBe(1)
  })
})

describe('who may do what', () => {
  it('keeps other companies, other branches and people without the permission out', async () => {
    await arrive('G1')
    const { id } = await only('waiting')
    const other = await t.company()
    await failsWith(other.owner.call(channelsApi.accept, { params: { id } }), 'not_found')
    await failsWith(other.owner.call(channelsApi.menu, { params: { id: app.id } }), 'not_found')
    const keeper = await t.person(company, 'store_keeper')
    await failsWith(keeper.call(channelsApi.queue), 'forbidden')
    const cashier = await t.person(company, 'cashier')
    await failsWith(
      cashier.call(channelsApi.saveApp, { params: { id: app.id }, body: appInput() }),
      'forbidden',
    )
    await failsWith(cashier.call(channelsApi.statements), 'forbidden')
    expect((await cashier.call(channelsApi.accept, { params: { id } })).order.state).toBe('accepted')
  })

  it('gets no made picture and no photo that needs a credit', async () => {
    const { brandId, menuId } = await t.as(company, async (ctx) =>
      ctx.tx.selectFrom('catalog.menu').select(['brandId', 'id as menuId']).executeTakeFirstOrThrow(),
    )
    await company.owner.call(libraryApi.add, {
      body: {
        brandId,
        menuId,
        sectionId: null,
        confirmed: true,
        recipes: false,
        ingredients: [],
        options: false,
        groups: [],
        dishes: [
          { key: 'hummus', priceFils: 2_800 },
          { key: 'fattoush', priceFils: 3_200 },
          { key: 'falafel', priceFils: 2_000 },
          { key: 'mutabal', priceFils: 2_400 },
        ],
      },
    })
    // Mutabbal gets a picture made by a computer, approved by the owner.
    await company.owner.call(catalogApi.saveMadePictures, {
      body: { enabled: true, provider: 'gemini', style: 'daylight', perDish: 2, editModel: null },
    })
    const mutabbal = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('catalog.item')
        .select('id')
        .where('libraryKey', '=', 'mutabal')
        .executeTakeFirstOrThrow(),
    )
    await company.owner.call(catalogApi.makePictures, { body: { itemIds: [mutabbal.id] } })
    await runAiJobs(t.app.services)
    const waiting = (await company.owner.call(catalogApi.madePictures)).items
    const draft = waiting.find((i) => i.itemId === mutabbal.id)?.drafts[0] ?? ''
    await company.owner.call(catalogApi.approvePicture, {
      params: { id: mutabbal.id },
      body: { fileId: draft },
    })
    // The owner photographed the falafel, and took a fattoush photo that asks for a credit.
    await t.as(company, async (ctx) => {
      for (const [name, origin, credit] of [
        ['Falafel', 'own', null],
        ['Fattoush', 'licensed', 'A Cook, CC BY 4.0'],
      ] as const) {
        const fileId = ctx.newId()
        await ctx.tx
          .insertInto('platform.file')
          .values({ id: fileId, companyId: ctx.companyId, mime: 'image/webp', size: 1, isPublic: true })
          .execute()
        await ctx.tx
          .insertInto('catalog.picture')
          .values({ id: ctx.newId(), companyId: ctx.companyId, fileId, origin, credit })
          .execute()
        await ctx.tx
          .updateTable('catalog.item')
          .set({ imageFileId: fileId })
          .where('name', '=', name)
          .execute()
      }
    })
    const view = await company.owner.call(channelsApi.menu, { params: { id: app.id } })
    const of = (name: string) => view.items.find((i) => i.name === name)
    expect(of('Hummus')).toMatchObject({ pictureFileId: null, problems: ['no_picture'] })
    expect(view.items.find((i) => i.menuItemId === mutabbal.id)).toMatchObject({
      pictureFileId: null,
      problems: ['ai_picture'],
    })
    expect(of('Fattoush')).toMatchObject({ pictureFileId: null, problems: ['picture_needs_credit'] })
    expect(of('Falafel')?.pictureFileId).not.toBeNull()
    expect(of('Falafel')?.problems).toEqual([])
  })

  it('never puts alcohol on an app menu', async () => {
    const view = await company.owner.call(channelsApi.menu, { params: { id: app.id } })
    const mojito = view.items.find((i) => i.menuItemId === menu.items.mojito)
    expect(mojito === undefined || mojito.notAllowed).toBe(true)
    // Weighed dishes are not sold on apps.
    expect(view.items.some((i) => i.menuItemId === menu.items.steak)).toBe(false)
  })
})
