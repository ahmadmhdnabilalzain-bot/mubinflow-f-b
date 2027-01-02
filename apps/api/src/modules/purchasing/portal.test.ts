import { readdirSync } from 'node:fs'
import { purchasingApi as api, identityApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { supplierLink } from './application/portal.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let company: TestCompany
let rice: string
let mine: { id: string; orderId: string; token: string }
let other: { id: string; orderId: string; token: string }

const pack = { packName: 'Bag 5 kg', packQty: 5_000_000 }

async function supplierWithOrder(name: string, priceFils: number) {
  const id = newId()
  await company.owner.call(api.saveSupplier, { params: { id }, body: { name } })
  await company.owner.call(api.savePrice, {
    params: { id },
    body: { ingredientId: rice, ...pack, priceFils },
  })
  const order = await company.owner.call(api.createOrder, {
    body: { supplierId: id, lines: [{ ingredientId: rice, ...pack, packs: 2_000, priceFils }] },
  })
  const { url } = await company.owner.call(api.makeSupplierLink, { params: { id } })
  return { id, orderId: order.id, token: url.split('/supplier/')[1] ?? '' }
}

beforeEach(async () => {
  company = await t.company()
  rice = newId()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: rice },
    body: { name: 'Rice', category: 'dry', baseUnit: 'g' },
  })
  mine = await supplierWithOrder('Gulf Foods', 2_500)
  other = await supplierWithOrder('Desert Dairy', 9_900)
})

const guest = () => t.anonymous()
const open = (token = mine.token) => guest().call(api.portal, { params: { token } })
const waiting = async () => (await company.owner.call(api.submissions)).filter((s) => s.status === 'new')
const answer = (id: string, accept = true) =>
  company.owner.call(api.answerSubmission, { params: { id }, body: { accept, reason: accept ? null : 'No' } })

async function sendFile(token: string, kind: string, orderId = '', mime = 'application/pdf') {
  const boundary = 'xx-part'
  const field = (name: string, value: string) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
  return t.app.http.inject({
    method: 'POST',
    url: `/api/purchasing/public/portal/${token}/file`,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload:
      field('kind', kind) +
      field('orderId', orderId) +
      field('reference', 'DN-7') +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="note.pdf"\r\n` +
      `Content-Type: ${mime}\r\n\r\n%PDF-1.4 delivery\r\n--${boundary}--\r\n`,
  })
}

describe("a supplier's own page", () => {
  it('shows only their own orders and prices', async () => {
    const page = await open()
    expect(page).toMatchObject({ supplierName: 'Gulf Foods' })
    expect(page.orders).toMatchObject([{ id: mine.orderId, lines: [{ name: 'Rice', packs: 2_000 }] }])
    expect(page.prices).toMatchObject([{ name: 'Rice', priceFils: 2_500 }])
    const text = JSON.stringify(page)
    expect(text).not.toContain('Desert')
    expect(text).not.toContain('9900')
    expect(text).not.toContain(other.orderId)
  })

  it('does not let them touch an order of another supplier', async () => {
    const theirLine = (await open(other.token)).orders[0]?.lines[0]?.id ?? ''
    const params = { token: mine.token }
    await expect(
      guest().call(api.portalConfirm, { params, body: { orderId: other.orderId } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      guest().call(api.portalChange, {
        params,
        body: { orderId: mine.orderId, lines: [{ orderLineId: theirLine, packs: 1_000 }] },
      }),
    ).rejects.toMatchObject({ status: 404 })
    expect((await sendFile(mine.token, 'bill', other.orderId)).statusCode).toBe(404)
    expect(await waiting()).toEqual([])
  })

  it('stops working when the link is withdrawn or replaced, and with a wrong secret', async () => {
    const [id] = mine.token.split('.')
    await expect(open(`${id}.nonsense`)).rejects.toMatchObject({ status: 404 })
    const { url } = await company.owner.call(api.makeSupplierLink, { params: { id: mine.id } })
    await expect(open()).rejects.toMatchObject({ status: 404 })
    const token = url.split('/supplier/')[1] ?? ''
    await expect(open(token)).resolves.toMatchObject({ supplierName: 'Gulf Foods' })
    await company.owner.call(api.revokeSupplierLink, { params: { id: mine.id } })
    await expect(open(token)).rejects.toMatchObject({ status: 404 })
    expect((await sendFile(token, 'bill')).statusCode).toBe(404)
    expect(await company.owner.call(api.supplierLink, { params: { id: mine.id } })).toEqual({ active: null })
  })

  it('ends when the supplier is switched off, and stays ended', async () => {
    const save = (status: 'active' | 'archived') =>
      company.owner.call(api.saveSupplier, { params: { id: mine.id }, body: { name: 'Gulf Foods', status } })
    await save('archived')
    await expect(open()).rejects.toMatchObject({ code: 'link_ended' })
    // A wrong secret still says nothing about it.
    await expect(open(`${mine.token.split('.')[0]}.nonsense`)).rejects.toMatchObject({ status: 404 })
    await save('active')
    await expect(open()).rejects.toMatchObject({ code: 'link_ended' })
    const { url } = await company.owner.call(api.makeSupplierLink, { params: { id: mine.id } })
    await expect(open(url.split('/supplier/')[1] ?? '')).resolves.toMatchObject({
      supplierName: 'Gulf Foods',
    })
  })

  it('ends after 90 days without use', async () => {
    const link = () => t.as(company, (ctx) => supplierLink(ctx, mine.id))
    t.clock.advance({ days: 89 })
    await open()
    // Using it starts the 90 days again.
    t.clock.advance({ days: 89 })
    await expect(open()).resolves.toMatchObject({ supplierName: 'Gulf Foods' })
    expect(await link()).toMatchObject({ active: { ended: false } })
    t.clock.advance({ days: 91 })
    await expect(open()).rejects.toMatchObject({ code: 'link_ended' })
    expect((await sendFile(mine.token, 'bill')).statusCode).toBe(409)
    expect(await link()).toMatchObject({ active: { ended: true } })
  })

  it('takes a confirmation once and tells the restaurant', async () => {
    const params = { token: mine.token }
    await guest().call(api.portalConfirm, { params, body: { orderId: mine.orderId } })
    const page = await guest().call(api.portalConfirm, { params, body: { orderId: mine.orderId } })
    expect(page.orders[0]).toMatchObject({ confirmed: true })
    expect(page.sent).toHaveLength(1)
    const told = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(told.items.filter((n) => n.kind === 'purchasing.supplier_sent')).toHaveLength(1)
  })

  it('changes an order only when the change is accepted', async () => {
    const line = (await open()).orders[0]?.lines[0]?.id ?? ''
    const send = () =>
      guest().call(api.portalChange, {
        params: { token: mine.token },
        body: { orderId: mine.orderId, lines: [{ orderLineId: line, packs: 1_000 }] },
      })
    const packs = async () =>
      (await company.owner.call(api.order, { params: { id: mine.orderId } })).lines[0]?.packs
    await send()
    expect(await packs()).toBe(2_000)
    const [first] = await waiting()
    expect(first).toMatchObject({ kind: 'change', changes: [{ was: 2_000, now: 1_000 }] })
    await answer(first?.id ?? '', false)
    expect(await packs()).toBe(2_000)
    expect((await open()).sent[0]).toMatchObject({ status: 'declined', reason: 'No' })
    await expect(answer(first?.id ?? '')).rejects.toMatchObject({ code: 'submission_answered' })
    await send()
    const [second] = await waiting()
    await answer(second?.id ?? '')
    expect(await packs()).toBe(1_000)
  })

  it('takes a new price only for things on their list, and only when accepted', async () => {
    const params = { token: mine.token }
    const line = { ingredientId: rice, ...pack, priceFils: 2_800 }
    await expect(
      guest().call(api.portalPrices, { params, body: { lines: [{ ...line, packName: 'Sack' }] } }),
    ).rejects.toMatchObject({ status: 404 })
    await guest().call(api.portalPrices, { params, body: { lines: [line] } })
    t.clock.advance({ minutes: 1 })
    const price = async () => (await open()).prices[0]?.priceFils
    expect(await price()).toBe(2_500)
    const [sent] = await waiting()
    await answer(sent?.id ?? '')
    expect(await price()).toBe(2_800)
  })

  it('keeps a file private, and opens a bill on the check screen when accepted', async () => {
    expect((await sendFile(mine.token, 'bill', mine.orderId, 'text/html')).statusCode).toBe(422)
    expect((await sendFile(mine.token, 'bill', mine.orderId)).statusCode).toBe(200)
    const [sent] = await waiting()
    expect(sent).toMatchObject({ kind: 'bill', reference: 'DN-7', orderNumber: 1 })
    const opened = await t.app.http.inject({ method: 'GET', url: `/api/files/${sent?.fileId}` })
    expect(opened.statusCode).not.toBe(200)
    const { draftId } = await answer(sent?.id ?? '')
    await expect(
      company.owner.call(api.billDraft, { params: { id: draftId ?? '' }, query: {} }),
    ).resolves.toMatchObject({ fileId: sent?.fileId })
  })
})

describe('what a link holder, and one branch, cannot do', () => {
  const onDisk = () =>
    readdirSync(t.app.services.config.dataDir, { recursive: true, withFileTypes: true }).filter((e) =>
      e.isFile(),
    ).length

  it('fills no disk with files that are refused', async () => {
    const before = onDisk()
    expect((await sendFile(mine.token, 'delivery_note', other.orderId)).statusCode).toBe(404)
    expect(onDisk()).toBe(before)
  })

  it('does not shrink a pack behind an unchanged price', async () => {
    const line = { ingredientId: rice, ...pack, packQty: 500_000, priceFils: 2_500 }
    await expect(
      guest().call(api.portalPrices, { params: { token: mine.token }, body: { lines: [line] } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('is answered only by somebody who buys for the branch of the order', async () => {
    const marina = (
      await company.owner.call(identityApi.createBranch, {
        body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
      })
    ).id
    const page = await open()
    const lineId = page.orders[0]?.lines[0]?.id ?? ''
    await guest().call(api.portalChange, {
      params: { token: mine.token },
      body: { orderId: mine.orderId, lines: [{ orderLineId: lineId, packs: 9_000 }] },
    })
    const [sent] = await waiting()
    const elsewhere = await t.person(company, 'manager', { branchId: marina })
    for (const accept of [true, false]) {
      await expect(
        elsewhere.call(api.answerSubmission, {
          params: { id: sent?.id ?? '' },
          body: { accept, reason: accept ? null : 'No' },
        }),
      ).rejects.toMatchObject({ status: 403 })
    }
    await answer(sent?.id ?? '')
  })
})
