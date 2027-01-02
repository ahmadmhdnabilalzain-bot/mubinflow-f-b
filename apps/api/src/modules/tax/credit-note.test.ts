import { identityApi, type SaleInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, issueCreditNote, issueInvoice } from './index.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ insideHotel: true })
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  await t.as(company, (ctx) =>
    ctx.tx
      .insertInto('tax.feeProfile')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        validFrom: '2026-01-01',
        serviceChargeBp: 1_000,
        municipalityFeeBp: 700,
        feeOnServiceCharge: true,
        vatOnFee: true,
      })
      .execute(),
  )
})
afterAll(() => t.close())

const line = (amountFils: number, qty = 1_000): SaleInput['lines'][number] => ({
  lineId: crypto.randomUUID(),
  menuItemId: null,
  name: 'Dish',
  nameAr: 'طبق',
  type: 'food',
  qty,
  soldBy: 'portion',
  unitPriceFils: Math.round((amountFils * 1_000) / qty),
  options: [],
  grossFils: amountFils,
  discountFils: 0,
  amountFils,
  vatCategory: 'S',
  chargeable: true,
})

const sell = (lines: SaleInput['lines'], roundingFils = 0) =>
  t.as(company, async (ctx) =>
    issueInvoice(ctx, {
      checkId: crypto.randomUUID(),
      orderId: null,
      orderNumber: null,
      channel: 'waiter',
      guestId: null,
      staffId: null,
      tableName: null,
      covers: null,
      buyer: null,
      lines,
      roundingFils,
      feeProfile: await feeProfile(ctx, { channel: 'waiter' }),
      payments: [
        {
          paymentId: crypto.randomUUID(),
          method: 'cash',
          amountFils: lines.reduce((s, l) => s + l.amountFils, roundingFils),
          tipFils: 0,
        },
      ],
    }),
  )

describe('credit notes', () => {
  it('reverses in parts and reaches exactly zero, fils for fils', async () => {
    const invoice = await sell([line(10_001, 3_000), line(3_333)], -9)
    const [first, second] = invoice.lines
    const notes = []
    for (const lines of [
      [{ lineId: first?.lineId ?? '', qty: 1_000 }],
      [{ lineId: second?.lineId ?? '' }],
      null,
    ]) {
      notes.push(
        await t.as(company, (ctx) =>
          issueCreditNote(ctx, { invoiceId: invoice.id, reason: 'Cold food', lines }),
        ),
      )
    }
    for (const key of Object.keys(invoice.totals) as (keyof typeof invoice.totals)[]) {
      expect(
        notes.reduce((s, n) => s + n.totals[key], 0),
        key,
      ).toBe(invoice.totals[key])
    }
    expect(notes.flatMap((n) => n.lines).reduce((s, l) => s + l.qty, 0)).toBe(4_000)
    expect(notes[0]?.number).toBe('B1-CN-000001')
    await expect(
      t.as(company, (ctx) => issueCreditNote(ctx, { invoiceId: invoice.id, reason: 'again' })),
    ).rejects.toMatchObject({ code: 'nothing_left' })
  })

  it('gives the cash rounding back once only lines that cost nothing are left', async () => {
    const invoice = await sell([line(2_140), line(0)], -40)
    const note = await t.as(company, (ctx) =>
      issueCreditNote(ctx, {
        invoiceId: invoice.id,
        reason: 'Cold food',
        lines: [{ lineId: invoice.lines[0]?.lineId ?? '' }],
      }),
    )
    expect(note.totals.roundingFils).toBe(-40)
    expect(note.totals.totalFils).toBe(invoice.totals.totalFils)
    // The free dish can still be credited, and takes nothing with it.
    const free = await t.as(company, (ctx) =>
      issueCreditNote(ctx, { invoiceId: invoice.id, reason: 'Cold food' }),
    )
    expect(free.totals).toMatchObject({ roundingFils: 0, totalFils: 0 })
  })

  it('never gives back more than is left, also when two people refund at once', async () => {
    const invoice = await sell([line(5_000)])
    const results = await Promise.allSettled(
      [1, 2, 3].map(() =>
        t.as(company, (ctx) => issueCreditNote(ctx, { invoiceId: invoice.id, reason: 'Refund' })),
      ),
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await expect(
      t.as(company, (ctx) =>
        issueCreditNote(ctx, {
          invoiceId: invoice.id,
          reason: 'More',
          lines: [{ lineId: invoice.lines[0]?.lineId ?? '', qty: 1 }],
        }),
      ),
    ).rejects.toMatchObject({ code: 'nothing_left' })
  })

  it('belongs to the branch and company of the invoice', async () => {
    const invoice = await sell([line(900)])
    const other = await t.company()
    for (const who of [other, { companyId: company.companyId, branchId: crypto.randomUUID() }]) {
      await expect(
        t.as(who, (ctx) => issueCreditNote(ctx, { invoiceId: invoice.id, reason: 'Not mine' })),
      ).rejects.toMatchObject({ code: 'not_found' })
    }
  })
})
