import type { Allergen, LabelInput, PaperReport, ReceiptDocument } from '@mubinflow/contracts'
import { unitPriceSold } from '@mubinflow/core'
import type { Words } from '../infrastructure/words.ts'
import { weightBarcode } from './barcode.ts'
import { center, pair, type Row, rule, space, text } from './paper.ts'

const aed = (fils: number) =>
  (fils / 100).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dubai',
  }).format(new Date(iso))
/** A date with no time, written as the other dates on paper are. */
const day = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date))
const clock = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Asia/Dubai' }).format(new Date(iso))
const quantity = (thousandths: number) => String(thousandths / 1_000)
const percent = (bp: number) => `${bp / 100}%`

/** Keeps a figure written after Arabic words on the right of them, where an English reader looks for it. */
const LTR = '\u200e'
const join = (en: string, ar?: string | null) => (ar ? `${en} / ${ar}${LTR}` : en)
const both = (words: Words, key: string) => {
  const { en, ar } = words(key)
  return join(en, ar)
}

/**
 * An invoice or credit note as the tax module describes it, in the order the printed page in the browser uses. Narrow
 * paper has no columns, so a full invoice says each line's unit price and VAT under it.
 */
export function receiptRows(doc: ReceiptDocument, words: Words, link: string | null = null): Row[] {
  const { seller, buyer, totals, credit } = doc
  const label = (key: string, value: string, more: { bold?: boolean; size?: 2 } = {}) =>
    pair(both(words, key), value, more)
  const title =
    doc.type === 'credit_note'
      ? doc.kind === 'receipt'
        ? 'doc.refund_receipt'
        : 'doc.credit_note'
      : doc.kind === 'receipt'
        ? 'doc.receipt'
        : 'doc.tax_invoice'
  const optional = (value: string | null | undefined, make: (v: string) => Row): Row[] =>
    value ? [make(value)] : []

  return [
    center(words(title).en, { size: 2, bold: true }),
    center(words(title).ar, { size: 2, bold: true }),
    space,
    center(seller.legalName, { bold: true }),
    ...optional(seller.legalNameAr, center),
    center(
      [seller.branchName, seller.address, both(words, `emirate.${seller.emirate}`)]
        .filter(Boolean)
        .join(', '),
    ),
    ...optional(seller.addressAr, center),
    ...optional(seller.phone, center),
    rule,
    ...optional(seller.trn, (v) => label('doc.trn', v)),
    ...optional(seller.tradeLicenceNo, (v) => label('doc.licence', v)),
    label('doc.number', doc.number),
    label('doc.issued', when(doc.issuedAt)),
    ...(doc.supplyDate === doc.businessDay ? [] : [label('doc.supply_date', doc.supplyDate)]),
    ...optional(doc.orderNumber, (v) => label('doc.order', [v, doc.tableName].filter(Boolean).join(' · '))),
    ...optional(doc.replacesNumber, (v) => label('doc.replaces', v)),
    ...(buyer
      ? [
          rule,
          label('doc.buyer', buyer.name),
          ...optional(buyer.address, (v) => label('doc.address', v)),
          ...optional(buyer.trn, (v) => label('doc.buyer_trn', v)),
        ]
      : []),
    ...(credit
      ? [
          rule,
          label('doc.original_invoice', credit.invoiceNumber),
          label('doc.issued', when(credit.invoiceIssuedAt)),
          label('doc.original_total', aed(credit.originalTotalFils)),
          label('doc.corrected_total', aed(credit.correctedTotalFils)),
          label('doc.difference', aed(totals.totalFils)),
          label('doc.reason', credit.reason),
        ]
      : []),
    rule,
    pair(both(words, 'doc.item'), both(words, 'doc.amount'), { bold: true }),
    rule,
    ...doc.lines.flatMap((line): Row[] => [
      pair(
        line.soldBy === 'weight'
          ? `${quantity(line.qty)} g · ${line.name}`
          : `${quantity(line.qty)} × ${line.name}`,
        aed(line.amountFils),
      ),
      ...optional(line.nameAr, text),
      ...line.options.flatMap((o) => [text(`+ ${join(o.name, o.nameAr)}`)]),
      ...(line.discountFils > 0 ? [text(`${both(words, 'doc.discount')} -${aed(line.discountFils)}`)] : []),
      ...(doc.kind === 'full'
        ? [
            text(
              `${words('doc.price').en} ${aed(unitPriceSold(line))}${line.soldBy === 'weight' ? ' / kg' : ''} · ${words('doc.vat_column').en} ${
                line.vatCategory === 'S' ? percent(doc.vatBp) : line.vatCategory
              } ${aed(line.vatFils)}`,
            ),
          ]
        : []),
    ]),
    rule,
    ...(totals.discountFils > 0 ? [label('doc.discount', aed(totals.discountFils))] : []),
    label('doc.net', aed(totals.netFils)),
    ...(totals.serviceChargeFils !== 0 ? [label('doc.service_charge', aed(totals.serviceChargeFils))] : []),
    ...(totals.municipalityFeeFils !== 0 ? [label('doc.fee', aed(totals.municipalityFeeFils))] : []),
    ...(doc.kind === 'receipt'
      ? []
      : doc.vatBreakdown.map((v) =>
          pair(
            `${both(words, 'doc.vat')} ${percent(v.rateBp)} (${words('doc.on').en} ${aed(v.taxableFils)})`,
            aed(v.vatFils),
          ),
        )),
    ...(totals.roundingFils !== 0 ? [label('doc.rounding', aed(totals.roundingFils))] : []),
    label('doc.total', `AED ${aed(totals.totalFils)}`, { bold: true, size: 2 }),
    ...doc.payments.map((p) => label(`doc.method_${p.method}`, aed(p.amountFils))),
    ...(doc.payments.some((p) => p.tipFils > 0)
      ? [label('doc.tip', aed(doc.payments.reduce((s, p) => s + p.tipFils, 0)))]
      : []),
    ...(doc.kind === 'receipt'
      ? []
      : [space, center(words('doc.currency_note').en), center(words('doc.currency_note').ar)]),
    ...(link
      ? [
          space,
          { type: 'qr', data: link } as const,
          center(words('paper.own_receipt').en),
          center(words('paper.own_receipt').ar),
        ]
      : []),
  ]
}

/** What the kitchen needs of a dish. */
export interface TicketDish {
  name: string
  nameAr: string | null
  qty: number
  soldBy: 'portion' | 'weight' | 'open'
  options: readonly { name: string; nameAr: string | null; qty: number }[]
  leaveOut: readonly string[]
  holds?: readonly ('pork' | 'alcohol')[] | undefined
  note: string | null
  seat: number | null
  setName: string | null
}

export interface TicketHead {
  orderNumber: number
  brand?: string | null
  tableNames: readonly string[]
  channel: string
  customerName: string | null
  covers: number | null
  waiterName: string | null
  stationName: string | null
  stationNameAr: string | null
  course: number
  rush: boolean
  /** Cooked a second time because it came back. */
  again?: boolean
  allergies: readonly Allergen[]
  note: string | null
  /** When a pre-order is wanted. */
  dueAt?: string | null
  /** Handed to a car: how, and what to look for. */
  handover?: 'curbside' | 'drive_thru' | null
  car?: string | null
  at: string
}

export type TicketKind =
  /** warned: the same dishes again, because an allergy was told after they were printed. */
  | { kind: 'new' | 'warned' }
  /** cancelled: the whole ticket. change: part of it; `still` is what remains to be made. */
  | { kind: 'change' | 'cancelled'; still: readonly TicketDish[]; reason: string | null; made: boolean }

function dishRows(dish: TicketDish, words: Words, crossed: boolean): Row[] {
  const amount = dish.soldBy === 'weight' ? `${dish.qty / 1_000} g` : `${quantity(dish.qty)} ×`
  const cancel = crossed ? `${words('paper.cancel').en} ` : ''
  return [
    text(`${cancel}${amount} ${dish.name}`, { size: 2, bold: true }),
    ...(dish.nameAr
      ? [text(`${crossed ? `${words('paper.cancel').ar} ` : ''}${dish.nameAr}`, { size: 2 })]
      : []),
    ...(dish.setName ? [text(`${both(words, 'paper.set')}: ${dish.setName}`)] : []),
    ...(dish.holds ?? []).map((h) => text(both(words, `paper.holds_${h}`), { size: 2, bold: true })),
    ...dish.options.map((o) =>
      text(`+ ${o.qty > 1 ? `${o.qty}× ` : ''}${join(o.name, o.nameAr)}`, { size: 2 }),
    ),
    ...dish.leaveOut.map((tag) => {
      const en = words(`tag.${tag}`)
        .en.replace(/^tag\./, '')
        .replaceAll('_', ' ')
      const ar = words(`tag.${tag}`)
        .ar.replace(/^tag\./, '')
        .replaceAll('_', ' ')
      return text(join(`${words('paper.no').en} ${en}`, `${words('paper.no').ar} ${ar}`), {
        size: 2,
        bold: true,
      })
    }),
    ...(dish.note ? [text(`${both(words, 'paper.note')}: ${dish.note}`, { size: 2, bold: true })] : []),
    ...(dish.seat ? [text(`${both(words, 'paper.seat')} ${dish.seat}`)] : []),
  ]
}

export function ticketRows(
  head: TicketHead,
  dishes: readonly TicketDish[],
  type: TicketKind,
  words: Words,
): Row[] {
  const banner = {
    new: 'paper.new_order',
    warned: 'paper.allergy_told',
    change: 'paper.change',
    cancelled: 'paper.cancelled',
  }[type.kind]
  const slip = type.kind === 'change' || type.kind === 'cancelled' ? type : null
  const where = head.tableNames.length
    ? `${words('paper.table').en} ${head.tableNames.join(' + ')}`
    : (head.customerName ?? words(`channel.${head.channel}`).en)
  const station = head.stationName
    ? join(head.stationName, head.stationNameAr)
    : both(words, 'paper.station_all')
  return [
    { type: 'banner', text: both(words, banner) },
    ...(head.again && type.kind === 'new'
      ? [{ type: 'banner' as const, text: both(words, 'paper.again') }]
      : []),
    ...(head.rush && type.kind === 'new'
      ? [{ type: 'banner' as const, text: both(words, 'paper.rush') }]
      : []),
    center(station, { bold: true }),
    ...(head.brand ? [center(head.brand, { size: 2, bold: true })] : []),
    center(where, { size: 3, bold: true }),
    pair(`${both(words, 'paper.order')} #${head.orderNumber}`, clock(head.at), { size: 2 }),
    ...(head.waiterName ? [pair(both(words, 'paper.waiter'), head.waiterName)] : []),
    ...(head.covers ? [pair(both(words, 'paper.guests'), String(head.covers))] : []),
    ...(head.course > 0 ? [center(both(words, `course.${head.course}`), { bold: true })] : []),
    ...(head.handover
      ? [
          center([both(words, `paper.${head.handover}`), head.car].filter(Boolean).join(': '), {
            size: 2,
            bold: true,
          }),
        ]
      : []),
    ...(head.dueAt
      ? [center(`${both(words, 'paper.due')}: ${when(head.dueAt)}`, { size: 2, bold: true })]
      : []),
    ...(head.allergies.length
      ? [
          {
            type: 'banner' as const,
            text: `${words('paper.allergy').en}: ${head.allergies.map((a) => words(`allergen.${a}`).en).join(', ')}`,
          },
          {
            type: 'banner' as const,
            text: `${words('paper.allergy').ar}: ${head.allergies.map((a) => words(`allergen.${a}`).ar).join('، ')}`,
          },
        ]
      : []),
    rule,
    ...dishes.flatMap((d, i) => [...(i ? [space] : []), ...dishRows(d, words, slip !== null)]),
    rule,
    ...(!slip
      ? head.note
        ? [text(`${both(words, 'paper.note')}: ${head.note}`, { size: 2 })]
        : []
      : [
          ...(slip.reason ? [text(`${both(words, 'paper.reason')}: ${slip.reason}`)] : []),
          text(both(words, slip.made ? 'paper.made' : 'paper.not_made'), { bold: true }),
          ...(slip.still.length
            ? [
                space,
                text(both(words, 'paper.still'), { bold: true }),
                ...slip.still.flatMap((d) => dishRows(d, words, false)),
              ]
            : []),
        ]),
  ]
}

export function reportRows(report: PaperReport, printedAt: string): Row[] {
  return [
    center(report.title.en, { size: 2, bold: true }),
    center(report.title.ar, { size: 2, bold: true }),
    center(when(printedAt)),
    rule,
    ...report.rows.map((row): Row => {
      if (row.type === 'rule') return rule
      if (row.type === 'heading') return text(join(row.en, row.ar), { bold: true })
      return row.value ? pair(join(row.en, row.ar), row.value) : text(join(row.en, row.ar))
    }),
  ]
}

export function labelRows(input: LabelInput, packedAt: string, words: Words): Row[] {
  const price = Math.round((input.grams * input.pricePerKgFils) / 1_000)
  const label = (key: string, value: string) => pair(both(words, key), value)
  return [
    center(input.name, { size: 2, bold: true }),
    ...(input.nameAr ? [center(input.nameAr, { size: 2, bold: true })] : []),
    label('paper.net_weight', `${input.grams} g`),
    label('paper.price_kg', `AED ${aed(input.pricePerKgFils)}`),
    pair(both(words, 'paper.price'), `AED ${aed(price)}`, { size: 2, bold: true }),
    label('paper.packed', when(packedAt)),
    ...(input.useBy ? [label('paper.use_by', day(input.useBy))] : []),
    ...(input.plu ? [{ type: 'barcode' as const, digits: weightBarcode(input.plu, input.grams) }] : []),
  ]
}

export function testRows(name: string, address: string, at: string, words: Words): Row[] {
  return [
    center(both(words, 'paper.test'), { size: 2, bold: true }),
    center(name, { bold: true }),
    center(address),
    center(when(at)),
    rule,
    text(words('paper.sample').en, { size: 2 }),
    text(words('paper.sample').ar, { size: 2 }),
    pair(`1 × ${words('paper.sample').en}`, '1,234.50'),
    rule,
    center(words('paper.test_ok').en),
    center(words('paper.test_ok').ar),
  ]
}

export interface BagLabel {
  orderNumber: number
  customerName: string | null
  channel: string
  bags: number
  allergens: readonly Allergen[]
}

/** The label of one bag of a takeaway or delivery order, in both languages. */
export function bagLabelRows(label: BagLabel, bag: number, words: Words): Row[] {
  const allergy = (language: 'en' | 'ar', separator: string) =>
    `${words('paper.allergy')[language]}: ${label.allergens.map((a) => words(`allergen.${a}`)[language]).join(separator)}`
  return [
    center(`#${label.orderNumber}`, { size: 2, bold: true }),
    ...(label.customerName ? [center(label.customerName, { size: 2 })] : []),
    center(both(words, `channel.${label.channel}`)),
    center(`${words('paper.bag').en} ${bag} ${words('paper.of').en} ${label.bags}`, { size: 2, bold: true }),
    center(`${words('paper.bag').ar} ${bag} ${words('paper.of').ar} ${label.bags}`, { size: 2, bold: true }),
    ...(label.allergens.length
      ? [center(allergy('en', ', '), { bold: true }), center(allergy('ar', '، '), { bold: true })]
      : []),
  ]
}

export interface OfferPaper {
  percentBp: number
  code: string
  expiresOn: string
  textEn: string
  textAr: string
  shopUrl: string
}

/** The slip that goes into the bag: money off the next order from the venue's own shop. */
export function offerRows(offer: OfferPaper, words: Words): Row[] {
  const off = (language: 'en' | 'ar') =>
    words('paper.offer_off')[language].replace('{percent}', String(offer.percentBp / 100))
  const day = offer.expiresOn.split('-').reverse().join('/')
  return [
    center(off('en'), { size: 2, bold: true }),
    center(off('ar'), { size: 2, bold: true }),
    ...(offer.textEn ? [center(offer.textEn)] : []),
    ...(offer.textAr ? [center(offer.textAr)] : []),
    center(offer.code, { size: 2, bold: true }),
    center(`${words('paper.offer_until').en} ${day}`),
    center(`${words('paper.offer_until').ar} ${day}`),
    { type: 'qr', data: offer.shopUrl },
    center(words('paper.offer_how').en),
    center(words('paper.offer_how').ar),
  ]
}
