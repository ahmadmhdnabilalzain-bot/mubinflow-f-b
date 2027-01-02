import { paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'
import { receivePayment } from './index.ts'

// A credit note made in the back office, away from any drawer: the money is owed until somebody gives it back.

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>

const id = () => crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  manager = await t.person(company, 'manager')
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})

/** A paid bill of two dishes. */
async function sale(method: 'cash' | 'card' = 'cash') {
  const order = await counterOrder(cashier, [
    { menuItemId: menu.items.margherita, qty: 1_000 },
    { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
  ])
  const paymentId = id()
  const path = { params: { id: order.checkId } }
  let invoiceId: string
  if (method === 'cash') {
    const paid = await cashier.call(paymentsApi.pay, {
      ...path,
      body: { paymentId, method, amountFils: order.totalFils },
    })
    invoiceId = paid.invoiceId as string
  } else {
    await cashier.call(paymentsApi.startCard, { ...path, body: { paymentId, amountFils: order.totalFils } })
    const done = await cashier.call(paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
    })
    invoiceId = done.invoiceId as string
  }
  const view = await cashier.call(paymentsApi.refundView, { params: { id: invoiceId } })
  const [first] = view.invoice.lines
  return { invoiceId, totalFils: order.totalFils, line: first as NonNullable<typeof first> }
}
const credit = (invoiceId: string, lineId: string | null, refundId = id()) =>
  company.owner.call(paymentsApi.creditInvoice, {
    params: { id: invoiceId },
    body: { refundId, reason: 'Cold food', lines: lineId ? [{ lineId }] : null },
  })
const owed = () => company.owner.call(paymentsApi.owedRefunds)
const give = (owedId: string, cardDone = false, who = manager) =>
  who.call(paymentsApi.giveOwed, { params: { id: owedId }, body: { cardDone } })
const balance = async () => {
  await t.drainEvents()
  return books(company, '2027-01-01')
}

describe('a credit note made away from the till', () => {
  it('records the money as owed, listed until it is handed over', async () => {
    const bill = await sale()
    const note = await credit(bill.invoiceId, bill.line.lineId)
    expect(note.owedFils).toBe(bill.line.amountFils)
    const list = await owed()
    expect(list).toMatchObject([
      { invoiceId: bill.invoiceId, creditNoteNumber: note.number, owedFils: note.owedFils },
    ])
    expect(list[0]?.methods).toEqual(['cash'])
    // Nothing has left the drawer yet, and the books show it as still to be matched.
    expect((await balance())['Bills not yet matched to a payment']).toBe(-note.owedFils)

    await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 2', floatFils: 20_000 } })
    const given = await give(list[0]?.id ?? '')
    expect(given).toMatchObject({ totalFils: note.owedFils, cashFils: note.owedFils })
    expect(await owed()).toEqual([])
    expect((await balance())['Bills not yet matched to a payment']).toBeUndefined()
    await expect(give(list[0]?.id ?? '')).rejects.toMatchObject({ code: 'nothing_owed' })
  })

  it('sent twice makes one note and owes once', async () => {
    const bill = await sale()
    const refundId = id()
    const first = await credit(bill.invoiceId, bill.line.lineId, refundId)
    expect(await credit(bill.invoiceId, bill.line.lineId, refundId)).toEqual(first)
    expect(await owed()).toHaveLength(1)
    expect(
      (await company.owner.call(taxApi.getInvoice, { params: { id: bill.invoiceId } })).creditNotes,
    ).toHaveLength(1)
  })

  it('finds the money of an invoice the till did not make, through the payments it names', async () => {
    const paymentId = id()
    // As for an event: an invoice and its money, with no till receipt.
    const invoiceId = await t.as(company, async (ctx) => {
      const invoice = await issueInvoice(ctx, {
        checkId: paymentId,
        orderId: null,
        orderNumber: null,
        channel: 'phone',
        guestId: null,
        staffId: null,
        tableName: null,
        covers: null,
        buyer: null,
        feeProfile: {
          ...(await feeProfile(ctx, { channel: 'phone' })),
          serviceChargeBp: 0,
          municipalityFeeBp: 0,
        },
        lines: [
          {
            lineId: id(),
            menuItemId: null,
            name: 'Deposit for an event',
            nameAr: 'عربون مناسبة',
            type: 'service',
            qty: 1_000,
            soldBy: 'open',
            unitPriceFils: 50_000,
            options: [],
            grossFils: 50_000,
            discountFils: 0,
            amountFils: 50_000,
            vatCategory: 'S',
            chargeable: false,
          },
        ],
        payments: [{ paymentId, method: 'bank_transfer', amountFils: 50_000, tipFils: 0 }],
      })
      await receivePayment(ctx, {
        paymentId,
        method: 'bank_transfer',
        amountFils: 50_000,
        detail: 'Event deposit',
        referenceId: paymentId,
        guestId: null,
        invoiceId: invoice.id,
      })
      return invoice.id
    })
    const note = await credit(invoiceId, null)
    expect(note.owedFils).toBe(50_000)
    const [row] = await owed()
    expect(row?.methods).toEqual(['bank_transfer'])
    await expect(give(row?.id ?? '')).resolves.toMatchObject({ totalFils: 50_000, cashFils: 0 })
    expect(await owed()).toEqual([])
  })

  it('sets the owed money aside in the very payment it came from, whatever is refunded after', async () => {
    const order = await counterOrder(cashier, [
      { menuItemId: menu.items.margherita, qty: 1_000 },
      { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
    ])
    const path = { params: { id: order.checkId } }
    const deposit = id()
    await cashier.call(paymentsApi.takeDeposit, {
      body: { paymentId: deposit, method: 'cash', amountFils: 2_000, detail: 'Party' },
    })
    await cashier.call(paymentsApi.pay, {
      ...path,
      body: { paymentId: id(), method: 'deposit', amountFils: 2_000, depositId: deposit },
    })
    t.clock.advance({ minutes: 1 })
    const paid = await cashier.call(paymentsApi.pay, {
      ...path,
      body: { paymentId: id(), method: 'cash', amountFils: order.totalFils - 2_000 },
    })
    const invoiceId = paid.invoiceId as string
    const view = await cashier.call(paymentsApi.refundView, { params: { id: invoiceId } })
    const [first, second] = [...view.invoice.lines].sort((a, b) => b.amountFils - a.amountFils)
    const note = await credit(invoiceId, first?.lineId ?? '')

    // The till gives back the rest of the bill before anybody hands the owed money over.
    await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 2', floatFils: 20_000 } })
    const rest = await manager.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'All of it', lines: [{ lineId: second?.lineId ?? '' }] },
    })
    const [row] = await owed()
    const given = await give(row?.id ?? '')
    expect(given.cashFils).toBe(note.owedFils)
    expect(rest.totalFils + given.totalFils).toBe(order.totalFils)
    expect(await owed()).toEqual([])
  })

  it('does not let the till give the same money a second time', async () => {
    const bill = await sale()
    const note = await credit(bill.invoiceId, bill.line.lineId)
    const rest = await cashier.call(paymentsApi.refundView, { params: { id: bill.invoiceId } })
    expect(rest.owedFils).toBe(note.owedFils)
    const lines = rest.invoice.lines
      .filter((l) => (rest.left[l.lineId] ?? 0) > 0)
      .map((l) => ({ lineId: l.lineId }))
    const preview = await cashier.call(paymentsApi.refundPreview, {
      params: { id: bill.invoiceId },
      body: { lines },
    })
    expect(preview.totalFils).toBe(bill.totalFils - note.owedFils)
  })

  it('has card money confirmed on the terminal, and cash only out of an open shift', async () => {
    const card = await sale('card')
    await credit(card.invoiceId, card.line.lineId)
    const [first] = await owed()
    await expect(give(first?.id ?? '')).rejects.toMatchObject({ code: 'give_back_on_terminal' })
    await give(first?.id ?? '', true)
    expect(await owed()).toEqual([])

    const cash = await sale()
    await credit(cash.invoiceId, cash.line.lineId)
    const [second] = await owed()
    await expect(give(second?.id ?? '')).rejects.toMatchObject({ code: 'no_shift' })
    await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 2', floatFils: 20_000 } })
    await expect(give(second?.id ?? '')).resolves.toMatchObject({ cashFils: cash.line.amountFils })
  })
})
