import { describe, expect, it } from 'vitest'
import { buildEInvoice, checkEInvoice, type EInvoiceSource } from './domain/einvoice.ts'
import { taxDocument } from './domain/totals.ts'
import { toUbl } from './domain/ubl.ts'

/**
 * The XML of documents like these passed the published PINT AE 1.0.5 schematron rules (see docs/modules/tax.md).
 * These tests keep what made them pass.
 */
const profile = {
  vatBp: 500,
  serviceChargeBp: 1_000,
  municipalityFeeBp: 700,
  feeOnServiceCharge: true,
  vatOnFee: true,
  priceBasis: 'all_inclusive' as const,
}

function source(
  change: Partial<Record<'buyer' | 'seller' | 'settings', object>> = {},
  credit = false,
): EInvoiceSource {
  const taxed = taxDocument(
    [
      {
        lineId: '00000000-0000-4000-8000-000000000001',
        menuItemId: null,
        name: 'Lunch <set> & tea',
        nameAr: null,
        type: 'food',
        qty: 1_000,
        soldBy: 'portion',
        unitPriceFils: 10_500,
        options: [],
        grossFils: 10_500,
        discountFils: 0,
        amountFils: 10_500,
        vatCategory: 'S',
        chargeable: true,
      },
    ],
    profile,
  )
  const invoice = {
    id: '00000000-0000-4000-8000-000000000002',
    number: 'B1-000001',
    businessDay: '2027-01-01',
    feeProfile: profile,
    buyer: {
      name: 'Creek Offices',
      trn: '100000000000103',
      address: 'Creek Road 2',
      emirate: 'DXB',
      ...change.buyer,
    },
    lines: taxed.lines,
    totals: taxed.totals,
    payments: [{ paymentId: '3', method: 'bank_transfer', amountFils: taxed.totals.totalFils, tipFils: 0 }],
  } as unknown as EInvoiceSource['invoice']
  return {
    invoice,
    document: credit
      ? ({
          ...invoice,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          number: 'B1-CN-000001',
        } as never)
      : invoice,
    vatBreakdown: taxed.vatBreakdown,
    seller: {
      name: 'Palm LLC',
      trn: '100000000000003',
      tradeLicenceNo: 'TL-1',
      address: 'Marina Walk 1',
      emirate: 'DXB',
      ...change.seller,
    },
    settings: {
      licenceAuthority: 'Dubai Economy',
      itemType: 'S',
      itemCode: '996331',
      tin: null,
      iban: null,
      ...change.settings,
    },
  }
}
const problems = (s: EInvoiceSource) => checkEInvoice(buildEInvoice(s))

describe('what an e-invoice must have', () => {
  it('is ready with a registered buyer, and asks a buyer without a tax number for their licence', () => {
    expect(problems(source())).toEqual([])
    expect(problems(source({ buyer: { trn: null } }))).toEqual(['buyer_licence'])
    expect(problems(source({ buyer: { trn: null, tradeLicenceNo: 'TL-9' } }))).toEqual(['buyer_authority'])
    const named = buildEInvoice(
      source({ buyer: { trn: null, tradeLicenceNo: 'TL-9', licenceAuthority: 'Dubai Economy' } }),
    )
    expect(named.buyer).toMatchObject({ endpoint: '9900000098', partyId: 'TL-9', legalIdType: 'TL' })
  })

  it('wants tax numbers that end in 03, and the number of an unregistered seller', () => {
    expect(problems(source({ buyer: { trn: '100000000000013' } }))).toContain('buyer_trn')
    const unregistered = { seller: { trn: null }, buyer: { tradeLicenceNo: 'TL-9', licenceAuthority: 'DED' } }
    expect(problems(source(unregistered))).toContain('seller_tin')
    const known = source({ ...unregistered, settings: { tin: '1000000000' } })
    expect(problems(known)).not.toContain('seller_tin')
    expect(buildEInvoice(known)).toMatchObject({ typeCode: '480', seller: { tin: '1000000000' } })
  })

  it('names a bank transfer only with the account, and says whether a credit note calls the sale off', () => {
    expect(buildEInvoice(source())).toMatchObject({ paymentMeansCode: '1', payeeAccount: null })
    const iban = 'AE070331234567890123456'
    expect(buildEInvoice(source({ settings: { iban } }))).toMatchObject({
      paymentMeansCode: '30',
      payeeAccount: iban,
    })
    expect(buildEInvoice(source({}, true))).toMatchObject({ typeCode: '381', reasonCode: 'DL8.61.1.A' })
  })
})

describe('what is paid', () => {
  it('does not count a bill put on an account as paid', () => {
    const onAccount = source()
    for (const p of onAccount.invoice.payments) p.method = 'house_account'
    const { totals, dueDate } = buildEInvoice(onAccount)
    expect(totals).toMatchObject({ paidFils: 0, dueFils: totals.inclusiveFils })
    expect(dueDate).toBe('2027-01-01')
  })
})

describe('the XML', () => {
  it('escapes names and leaves no element empty', () => {
    const xml = toUbl(buildEInvoice(source()))
    expect(xml).toContain('<cbc:Name>Lunch &lt;set&gt; &amp; tea</cbc:Name>')
    expect(xml).not.toMatch(/<(cbc|cac):\w+[^>]*><\/\1:/)
    expect(xml).toContain('<cbc:ProfileExecutionID>00000000</cbc:ProfileExecutionID>')
  })
})
