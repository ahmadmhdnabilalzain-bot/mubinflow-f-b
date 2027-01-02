import { type BridgeResult, devicesApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

/** A card machine the till sends to: only the machine says whether the card was charged, while it can. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let bridge: Client
let checkId: string
let totalFils: number
let paymentId: string

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await company.owner.call(devicesApi.addPeripheral, {
    body: { kind: 'terminal', name: 'Front', connection: 'test', provider: 'test', routes: [] },
  })
  const { settings } = await company.owner.call(paymentsApi.till)
  await company.owner.call(paymentsApi.saveTillSettings, { body: { ...settings, terminal: 'connected' } })
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Back office PC', kind: 'bridge' },
    branchId: company.branchId,
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  bridge = new Client(t.app, { deviceToken })
  ;({ checkId, totalFils } = await counterOrder(company.owner, [
    { menuItemId: menu.items.margherita, qty: 1_000 },
  ]))
  paymentId = newId()
  await company.owner.call(paymentsApi.startCard, {
    params: { id: checkId },
    body: { paymentId, amountFils: totalFils },
  })
  await company.owner.call(paymentsApi.sendToTerminal, { params: { id: paymentId } })
})

/** What the bridge is given to do now. */
const take = async () => (await bridge.call(devicesApi.bridgeJobs)).jobs
const machineSays = async (jobId: string, result: BridgeResult['result']) => {
  await bridge.call(devicesApi.bridgeResult, { params: { id: jobId }, body: { result } })
  await t.drainEvents()
}
const theSale = async () => {
  const [job] = await take()
  return job?.id ?? ''
}
const typed = (result: 'approved' | 'declined' | 'unsure') =>
  company.owner.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result } })
const byHand = (reason?: string) =>
  company.owner.call(paymentsApi.resolve, {
    params: { id: paymentId },
    body: { decision: 'taken', ...(reason ? { reason } : {}) },
  })
const bill = () => company.owner.call(paymentsApi.check, { params: { id: checkId } })
const doubts = () => company.owner.call(paymentsApi.doubts)

describe('while the machine has the sale', () => {
  it('takes no "approved" typed by hand, and books nothing when the machine declines', async () => {
    const sale = await theSale()
    await expect(typed('approved')).rejects.toMatchObject({ code: 'machine_working' })
    await machineSays(sale, 'declined')
    await expect(bill()).resolves.toMatchObject({ status: 'open', openFils: totalFils, payments: [] })
    expect(await doubts()).toHaveLength(0)
  })

  it('only asks the machine to stop when "declined" or "not sure" is tapped', async () => {
    const sale = await theSale()
    await expect(typed('unsure')).resolves.toMatchObject({ state: 'waiting' })
    await expect(typed('declined')).resolves.toMatchObject({ state: 'waiting' })
    // The card had gone through all the same: the machine's word is what counts.
    await machineSays(sale, 'approved')
    await expect(bill()).resolves.toMatchObject({ status: 'paid', openFils: 0 })
  })
})

describe('after the answer of the machine is lost', () => {
  const lose = async () => {
    await machineSays(await theSale(), 'unsure')
    // Asked about by itself, and the machine cannot tell yet.
    const [inquiry] = await take()
    await machineSays(inquiry?.id ?? '', 'unsure')
  }

  it('takes a hand answer only with a reason, marks it, and asks the machine again', async () => {
    await lose()
    await expect(typed('approved')).rejects.toMatchObject({ code: 'machine_doubt' })
    await expect(byHand()).rejects.toMatchObject({ code: 'reason_needed' })
    await expect(byHand('The slip says approved')).resolves.toMatchObject({ state: 'paid' })
    const after = await bill()
    expect(after.status).toBe('paid')
    expect(after.payments).toMatchObject([{ method: 'card', detail: expect.stringContaining('unconfirmed') }])
    expect((await take()).map((job) => job.kind)).toEqual(['terminal_inquiry'])
  })

  it('opens the bill again and tells the manager when the machine then says declined', async () => {
    await lose()
    await byHand('The slip says approved')
    const [again] = await take()
    await machineSays(again?.id ?? '', 'declined')

    await expect(bill()).resolves.toMatchObject({ status: 'open', openFils: totalFils })
    expect(await doubts()).toMatchObject([{ id: paymentId, problem: 'machine_declined' }])
    // No money arrived: the card account holds nothing of it.
    const date = t.clock.now().toISOString().slice(0, 10)
    await t.drainEvents()
    const balances = await books(company, date)
    expect(Object.keys(balances).filter((name) => /card/i.test(name))).toEqual([])
    // Seen by the manager, the doubt is gone and the bill can be paid.
    await company.owner.call(paymentsApi.resolve, {
      params: { id: paymentId },
      body: { decision: 'not_taken' },
    })
    expect(await doubts()).toHaveLength(0)
    await expect(bill()).resolves.toMatchObject({ openFils: totalFils, freeFils: totalFils })
  })

  it('changes nothing more when the machine then says approved', async () => {
    await lose()
    await byHand('The slip says approved')
    const [again] = await take()
    await machineSays(again?.id ?? '', 'approved')
    await expect(bill()).resolves.toMatchObject({ status: 'paid', openFils: 0 })
    expect(await doubts()).toHaveLength(0)
  })
})
