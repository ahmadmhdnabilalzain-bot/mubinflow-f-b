import type { CreditNoteDocument, InvoiceDocument, InvoiceLine } from '@mubinflow/contracts'
import { addDays, type VatBreakdown } from '@mubinflow/core'

/** The data an accredited provider needs to build a PINT AE document. Names follow the field list. */
export interface EInvoiceData {
  customizationId: string
  profileId: string
  id: string
  uuid: string
  issueDate: string
  /** 380 invoice, 381 credit note, 480 out of scope of VAT, 81 its credit note. */
  typeCode: '380' | '381' | '480' | '81'
  executionId: string
  currency: 'AED'
  dueDate: string | null
  paymentMeansCode: string | null
  /** The account to pay into, with means 30. */
  payeeAccount: string | null
  /** Credit notes only. */
  originalInvoiceNumber: string | null
  reasonCode: string | null
  seller: Party
  buyer: Party
  lines: EInvoiceLine[]
  /** rate is null where the category carries none (E and O). */
  charges: { reason: string; amountFils: number; category: string; rate: number | null }[]
  vatBreakdown: { category: string; rate: number | null; taxableFils: number; vatFils: number }[]
  totals: {
    linesFils: number
    chargesFils: number
    exclusiveFils: number
    vatFils: number
    inclusiveFils: number
    paidFils: number
    roundingFils: number
    dueFils: number
  }
}

export interface Party {
  endpointScheme: '0235'
  endpoint: string | null
  vatId: string | null
  /** Identifier of a party that has no tax number. */
  partyId: string | null
  /** Tax identification number of a seller without VAT registration. */
  tin: string | null
  legalId: string | null
  legalIdType: 'TL' | null
  authority: string | null
  name: string
  addressLine: string | null
  city: string | null
  country: 'AE'
  emirate: string | null
}

export interface EInvoiceLine {
  id: number
  quantity: number
  unitCode: 'C62' | 'GRM'
  name: string
  description: string
  netFils: number
  /** Price of one unit without VAT, up to six decimals of a dirham. */
  netPrice: number
  grossPrice: number
  baseQuantity: 1
  category: string
  rate: number | null
  vatFils: number
  /** What the line comes to with its VAT. */
  amountFils: number
  itemType: 'G' | 'S' | 'B' | null
  itemCode: string | null
}

export interface EInvoiceSeller {
  name: string
  trn: string | null
  tradeLicenceNo: string | null
  address: string | null
  emirate: string
}

export interface EInvoiceSource {
  document: InvoiceDocument | CreditNoteDocument
  invoice: InvoiceDocument
  vatBreakdown: VatBreakdown[]
  seller: EInvoiceSeller
  settings: {
    licenceAuthority: string | null
    itemType: 'G' | 'S' | 'B' | null
    itemCode: string | null
    tin: string | null
    iban: string | null
  }
}

/** Codes for the payment means list UNCL4461. */
const MEANS: Record<string, string> = { cash: '10', card: '48', online: '68', bank_transfer: '30' }
const UNPAID: readonly string[] = ['house_account', 'room_charge']
/** Sent to a buyer who is not on the UAE e-invoicing system. */
const NOT_ON_SYSTEM = '9900000098'

const isCredit = (d: InvoiceDocument | CreditNoteDocument): d is CreditNoteDocument => 'invoiceId' in d

export function buildEInvoice(source: EInvoiceSource): EInvoiceData {
  const { document, invoice, seller, settings } = source
  const credit = isCredit(document)
  const registered = !!seller.trn
  const buyer = invoice.buyer
  const rateOf = (category: string) =>
    category === 'S' ? invoice.feeProfile.vatBp / 100 : category === 'Z' ? 0 : null
  const line = (l: InvoiceLine, i: number): EInvoiceLine => {
    const quantity = l.qty / 1_000
    const price = Math.round((l.netFils / 100 / quantity) * 1e6) / 1e6
    return {
      id: i + 1,
      quantity,
      unitCode: l.soldBy === 'weight' ? 'GRM' : 'C62',
      name: l.name,
      description: [l.name, ...l.options.map((o) => o.name)].join(', '),
      netFils: l.netFils,
      netPrice: price,
      grossPrice: price,
      baseQuantity: 1,
      category: registered ? l.vatCategory : 'O',
      rate: registered ? rateOf(l.vatCategory) : null,
      vatFils: l.vatFils,
      amountFils: l.netFils + l.vatFils,
      itemType: settings.itemType,
      itemCode: settings.itemCode,
    }
  }
  const { totals } = document
  const chargeCategory = registered ? 'S' : 'O'
  const charges = [
    {
      reason: 'Service charge',
      amountFils: totals.serviceChargeFils,
      category: chargeCategory,
      rate: registered ? rateOf('S') : null,
    },
    {
      reason: 'Municipality or tourism fee',
      amountFils: totals.municipalityFeeFils,
      category: registered && invoice.feeProfile.vatOnFee ? 'S' : 'O',
      rate: registered && invoice.feeProfile.vatOnFee ? rateOf('S') : null,
    },
  ].filter((c) => c.amountFils !== 0)
  const breakdown = source.vatBreakdown.map((b) => ({
    category: registered ? b.category : 'O',
    rate: registered && (b.category === 'S' || b.category === 'Z') ? b.rateBp / 100 : null,
    taxableFils: b.taxableFils,
    vatFils: b.vatFils,
  }))
  const outsideVat = charges.filter((c) => c.category === 'O').reduce((s, c) => s + c.amountFils, 0)
  if (registered && outsideVat !== 0) {
    breakdown.push({ category: 'O', rate: null, taxableFils: outsideVat, vatFils: 0 })
  }
  const linesFils = document.lines.reduce((s, l) => s + l.netFils, 0)
  const chargesFils = charges.reduce((s, c) => s + c.amountFils, 0)
  const exclusiveFils = linesFils + chargesFils
  const inclusiveFils = exclusiveFils + totals.vatFils
  // A bill put on an account or a room is still to be paid.
  const paidFils = credit
    ? 0
    : invoice.payments.filter((p) => !UNPAID.includes(p.method)).reduce((s, p) => s + p.amountFils, 0)
  const means = invoice.payments.find((p) => MEANS[p.method])?.method
  // A transfer is named only with the account it goes to.
  const code = means === 'bank_transfer' && !settings.iban ? undefined : means && MEANS[means]
  const wholly =
    credit &&
    document.totals.totalFils === invoice.totals.totalFils &&
    invoice.lines.length === document.lines.length
  return {
    customizationId: 'urn:peppol:pint:billing-1@ae-1',
    profileId: 'urn:peppol:bis:billing',
    id: document.number,
    uuid: document.id,
    issueDate: document.businessDay,
    typeCode: credit ? (registered ? '381' : '81') : registered ? '380' : '480',
    executionId: '00000000',
    currency: 'AED',
    dueDate: credit || inclusiveFils + totals.roundingFils - paidFils <= 0 ? null : document.businessDay,
    paymentMeansCode: credit ? null : (code ?? '1'),
    payeeAccount: !credit && code === MEANS.bank_transfer ? settings.iban : null,
    originalInvoiceNumber: credit ? document.invoiceNumber : null,
    // A: the sale is called off. C: what is asked for it is changed.
    reasonCode: credit ? (wholly ? 'DL8.61.1.A' : 'DL8.61.1.C') : null,
    seller: {
      endpointScheme: '0235',
      endpoint: seller.trn?.slice(0, 10) ?? settings.tin,
      vatId: seller.trn,
      partyId: null,
      tin: seller.trn ? null : settings.tin,
      legalId: seller.tradeLicenceNo,
      legalIdType: 'TL',
      authority: settings.licenceAuthority,
      name: seller.name,
      addressLine: seller.address,
      city: seller.emirate,
      country: 'AE',
      emirate: seller.emirate,
    },
    buyer: {
      endpointScheme: '0235',
      endpoint: buyer?.trn ? buyer.trn.slice(0, 10) : NOT_ON_SYSTEM,
      vatId: buyer?.trn ?? null,
      partyId: buyer?.trn ? null : (buyer?.tradeLicenceNo ?? null),
      tin: null,
      legalId: buyer?.tradeLicenceNo ?? null,
      legalIdType: buyer?.tradeLicenceNo ? 'TL' : null,
      authority: buyer?.tradeLicenceNo ? (buyer.licenceAuthority ?? null) : null,
      name: buyer?.name ?? '',
      addressLine: buyer?.address ?? null,
      city: buyer?.emirate ?? null,
      country: 'AE',
      emirate: buyer?.emirate ?? null,
    },
    lines: document.lines.map(line),
    charges,
    vatBreakdown: breakdown,
    totals: {
      linesFils,
      chargesFils,
      exclusiveFils,
      vatFils: totals.vatFils,
      inclusiveFils,
      paidFils,
      roundingFils: totals.roundingFils,
      dueFils: inclusiveFils + totals.roundingFils - paidFils,
    },
  }
}

/** Fifteen digits that start with 1 and end with 03. */
const TRN = /^1\d{12}03$/
const EMIRATE_CODES = ['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ']

/** What is missing or wrong, as codes the screen explains. Empty: ready to send. */
export function checkEInvoice(data: EInvoiceData): string[] {
  const problems: string[] = []
  const need = (ok: unknown, code: string) => {
    if (!ok) problems.push(code)
  }
  const registered = data.typeCode === '380' || data.typeCode === '381'
  if (registered) need(TRN.test(data.seller.vatId ?? ''), 'seller_trn')
  else need(data.seller.endpoint, 'seller_tin')
  if (data.buyer.vatId) need(TRN.test(data.buyer.vatId), 'buyer_trn')
  // A buyer who is not on the system must be named by a number all the same, and so must the buyer of a document
  // outside VAT.
  if (!data.buyer.vatId || !registered) need(data.buyer.legalId, 'buyer_licence')
  if (data.buyer.legalId) need(data.buyer.authority, 'buyer_authority')
  // Why a supply is exempt must be said with a code the system does not know.
  need(
    data.lines.every((l) => l.category !== 'E'),
    'exempt_reason',
  )
  if (registered) {
    need(
      data.lines.some((l) => l.category !== 'E' && l.category !== 'O'),
      'nothing_taxable',
    )
  }
  need(data.seller.legalId, 'seller_licence')
  need(data.seller.authority, 'seller_authority')
  need(data.seller.addressLine, 'seller_address')
  need(data.buyer.name, 'buyer_name')
  need(data.buyer.addressLine, 'buyer_address')
  need(data.buyer.emirate && EMIRATE_CODES.includes(data.buyer.emirate), 'buyer_emirate')
  need(
    data.lines.every((l) => l.itemType && l.itemCode),
    'item_code',
  )
  need(data.lines.length > 0, 'no_lines')
  need(
    data.vatBreakdown.every(
      (b) => Math.abs(Math.round((b.taxableFils * (b.rate ?? 0)) / 100) - b.vatFils) <= 2,
    ),
    'vat_arithmetic',
  )
  const { totals } = data
  need(
    totals.exclusiveFils === totals.linesFils + totals.chargesFils &&
      totals.inclusiveFils === totals.exclusiveFils + totals.vatFils &&
      totals.dueFils === totals.inclusiveFils - totals.paidFils + totals.roundingFils,
    'totals',
  )
  return problems
}

/** Counts Monday to Friday, leaving out the public holidays given. */
export function addBusinessDays(
  date: string,
  days: number,
  holidays: ReadonlySet<string> = new Set(),
): string {
  let day = date
  for (let left = days; left > 0; ) {
    day = addDays(day, 1)
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day)) left -= 1
  }
  return day
}
