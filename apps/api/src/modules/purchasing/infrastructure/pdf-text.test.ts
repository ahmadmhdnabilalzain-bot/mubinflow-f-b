import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { parseBillRows } from '../domain/bill-text.ts'
import { pdfRows } from './pdf-text.ts'

// Made with Chromium's "save as PDF": packed streams, fonts with their own codes, as most billing programs write.
const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url))

/** A small PDF with a plain font, the other common kind. */
const handMade = (content: string, pack = false) => {
  const body = pack ? deflateSync(Buffer.from(content, 'latin1')) : Buffer.from(content, 'latin1')
  return Buffer.concat([
    Buffer.from(
      `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n4 0 obj<</Length ${body.length}${pack ? '/Filter/FlateDecode' : ''}>>stream\n`,
    ),
    body,
    Buffer.from('\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
  ])
}

describe('the text layer of a PDF', () => {
  it('gives the rows and columns of a bill made by a billing program', () => {
    const bill = parseBillRows(pdfRows(fixture('bill-en.pdf')))
    expect(bill).toEqual({
      supplierName: 'Emirates Poultry LLC',
      supplierTrn: '100000000000003',
      number: 'EP-2291',
      date: '2027-01-03',
      netAed: 200,
      vatAed: 10,
      totalAed: 210,
      lines: [
        { text: 'Fresh chicken breast 2.5KG', quantity: 4, unit: 'ctn', netAed: 180, vatAed: 9 },
        { text: 'Delivery charge', quantity: 1, unit: null, netAed: 20, vatAed: 1 },
      ],
    })
  })

  it('reads an Arabic bill the right way round', () => {
    const bill = parseBillRows(pdfRows(fixture('bill-ar.pdf')))
    expect(bill).toMatchObject({
      supplierName: 'مزارع الوادي',
      supplierTrn: '100000000000003',
      number: '5518',
      date: '2027-01-04',
      netAed: 180,
      vatAed: 9,
      totalAed: 189,
      lines: [{ text: 'دجاج طازج', quantity: 10, netAed: 180 }],
    })
  })

  it('understands plain fonts, packed or not', () => {
    const content =
      'BT /F1 11 Tf 50 750 Td (Gulf Foods) Tj 0 -30 Td (Tomatoes 5 kg) Tj 200 0 Td (6.00) Tj 100 0 Td (30.00) Tj ET'
    for (const pack of [false, true]) {
      expect(pdfRows(handMade(content, pack))).toEqual([['Gulf Foods'], ['Tomatoes 5 kg', '6.00', '30.00']])
    }
  })

  it('gives nothing, and does not fail, for a scan, a locked file, rubbish or a bomb', () => {
    expect(pdfRows(Buffer.from('%PDF-1.4\n%%EOF'))).toEqual([])
    expect(pdfRows(Buffer.from('not a pdf at all'))).toEqual([])
    expect(pdfRows(Buffer.concat([fixture('bill-en.pdf'), Buffer.from('<</Encrypt 9 0 R>>')]))).toEqual([])
    expect(pdfRows(handMade('BT /F1 11 Tf (x) Tj ET '.repeat(1_000_000), true))).toEqual([])
    const cut = fixture('bill-en.pdf').subarray(0, 4_000)
    expect(() => pdfRows(cut)).not.toThrow()
  })
})
