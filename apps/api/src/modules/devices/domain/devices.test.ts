import type { PrintRoute } from '@mubinflow/contracts'
import { encode } from 'uqr'
import { describe, expect, it } from 'vitest'
import { render } from '../infrastructure/render.ts'
import { checkDigit, ean13Bars, readWeightBarcode, weightBarcode } from './barcode.ts'
import { CUT, DRAWER, page, raster } from './escpos.ts'
import { printerForTill, printersFor } from './routing.ts'

describe('scale barcodes', () => {
  it('carries the item number and the weight, and catches a wrong reading', () => {
    // A known EAN-13: 4006381333931.
    expect(checkDigit('400638133393')).toBe(1)
    const code = weightBarcode('123', 350)
    expect(code).toMatch(/^210012300350\d$/)
    expect(readWeightBarcode(code)).toEqual({ plu: '123', grams: 350 })
    const misread = `${code.slice(0, 11)}${(Number(code[11]) + 1) % 10}${code[12]}`
    expect(readWeightBarcode(misread)).toBeNull()
    expect(readWeightBarcode('6291041500213')).toBeNull()
    expect(() => weightBarcode('1', 100_000)).toThrow()
  })

  it('draws 95 stripes between the guard bars', () => {
    const bars = ean13Bars('4006381333931')
    expect(bars).toHaveLength(95)
    expect([bars.slice(0, 3), bars.slice(45, 50), bars.slice(92)]).toEqual(['101', '01010', '101'])
    // The digit 0 after a leading 4 uses the L pattern.
    expect(bars.slice(3, 10)).toBe('0001101')
  })
})

describe('printer bytes', () => {
  it('packs dots eight to a byte, the leftmost highest', () => {
    const data = new Uint8Array(12 * 2)
    data[0] = 1
    data[11] = 1
    data[12 + 7] = 1
    expect([...raster({ width: 12, height: 2, data })]).toEqual([
      0x1d, 0x76, 0x30, 0, 2, 0, 2, 0, 0x80, 0x10, 0x01, 0,
    ])
  })

  it('splits a long page into bands and ends with a cut, opening the drawer first', () => {
    const dots = { width: 8, height: 300, data: new Uint8Array(2400) }
    const bytes = page(dots, { cut: true, drawer: true })
    expect([...bytes.slice(0, 7)]).toEqual([0x1b, 0x40, ...DRAWER])
    // Three bands of at most 128 rows, each with its own header.
    expect(bytes.length).toBe(2 + DRAWER.length + 300 + 3 * 8 + CUT.length)
    expect([...bytes.slice(-CUT.length)]).toEqual([...CUT])
  })
})

const route = (use: PrintRoute['use'], more: Partial<PrintRoute> = {}): PrintRoute => ({
  use,
  stationIds: [],
  areas: [],
  channels: [],
  tillIds: [],
  copies: 1,
  ...more,
})

describe('routing', () => {
  const grill = { id: 'grill', routes: [route('kitchen', { areas: ['grill'] })] }
  const pass = { id: 'pass', routes: [route('kitchen', { copies: 2 })] }
  const delivery = { id: 'delivery', routes: [route('kitchen', { channels: ['aggregator'] })] }
  const bar = { id: 'bar', routes: [route('kitchen', { stationIds: ['s-bar'] }), route('receipt')] }
  const counter = { id: 'counter', routes: [route('receipt', { tillIds: ['till-2'] })] }
  const all = [grill, pass, delivery, bar, counter]
  const ids = (found: { printer: { id: string }; copies: number }[]) =>
    found.map((f) => `${f.printer.id}x${f.copies}`)

  it('sends one dish to every printer whose station, area and order type match', () => {
    expect(
      ids(printersFor(all, { use: 'kitchen', area: 'grill', channel: 'waiter', stationId: null })),
    ).toEqual(['grillx1', 'passx2'])
    expect(
      ids(printersFor(all, { use: 'kitchen', area: 'bar', channel: 'aggregator', stationId: 's-bar' })),
    ).toEqual(['passx2', 'deliveryx1', 'barx1'])
  })

  it("prints a receipt once, on the till's own printer when it has one", () => {
    expect(printerForTill(all, 'receipt', 'till-2')?.printer.id).toBe('counter')
    expect(printerForTill(all, 'receipt', 'till-1')?.printer.id).toBe('bar')
    expect(printerForTill(all, 'receipt', null)?.printer.id).toBe('bar')
    expect(printerForTill(all, 'label', null)).toBeUndefined()
  })
})

describe('paper', () => {
  const inkRows = (dots: { width: number; height: number; data: Uint8Array }) => {
    let right = 0
    for (let i = 0; i < dots.data.length; i++) if (dots.data[i]) right = Math.max(right, i % dots.width)
    return right
  }

  it('keeps long names on the paper, in both scripts', async () => {
    const long =
      'Margherita with extra buffalo mozzarella, sun-dried tomatoes, rocket and a very long afterthought'
    const narrow = await render([{ type: 'pair', left: long, right: '85.00', size: 2 }], 384)
    const one = await render([{ type: 'pair', left: 'Latte', right: '85.00', size: 2 }], 384)
    expect(narrow.height).toBeGreaterThan(one.height * 3)
    const arabic = await render(
      [{ type: 'text', text: 'بيتزا مارغريتا مع جبنة موزاريلا إضافية وريحان طازج' }],
      384,
    )
    expect(arabic.data.some((d) => d === 1)).toBe(true)
    // Arabic starts at the right edge.
    expect(inkRows(arabic)).toBeGreaterThan(370)
  })

  it('has the same line height for any words, so columns stay level', async () => {
    const height = async (text: string) => (await render([{ type: 'text', text }], 576)).height
    const heights = await Promise.all(['-', 'aaa', 'Agjy|', 'شكرا', '123', 'ÄÉ', 'لَُّإِ'].map(height))
    expect(new Set(heights).size).toBe(1)
  })
})

describe('the code on a receipt', () => {
  const link = `https://app.mubinflow.example/receipt/${'Ab3-_x9QkLmN0pRsTuVwXy.'.repeat(4).slice(0, -1)}`

  it.each([576, 384])('comes out of the printer exactly as encoded, on %i dots', async (width) => {
    const dots = await render([{ type: 'qr', data: link }], width)
    const { data, size } = encode(link, { ecc: 'M', border: 4 })
    // The sheet leaves 8 dots above what it prints and 16 below.
    const module = (dots.height - 24) / size
    // Large enough for a phone to read on thermal paper, about 0.4 mm and up.
    expect(Number.isInteger(module) && module >= 3).toBe(true)
    const left = Math.floor((width - size * module) / 2)
    const at = (x: number, y: number) =>
      dots.data[(8 + Math.floor((y + 0.5) * module)) * width + left + Math.floor((x + 0.5) * module)] === 1
    expect(data.map((row, y) => row.map((_, x) => at(x, y)))).toEqual(data)
  })
})
