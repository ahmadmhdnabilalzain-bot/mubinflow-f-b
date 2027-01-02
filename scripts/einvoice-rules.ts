/**
 * Writes e-invoices with our own code and runs them through the OpenPeppol PINT AE schematron rules.
 * The rules and the Saxon processor come from Maven Central, pinned by their checksums, and are kept in `.data`.
 * Needs Java. Run with `pnpm check:einvoice`.
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildEInvoice, checkEInvoice } from '../apps/api/src/modules/tax/domain/einvoice.ts'
import { taxDocument } from '../apps/api/src/modules/tax/domain/totals.ts'
import { toUbl } from '../apps/api/src/modules/tax/domain/ubl.ts'

const MAVEN = 'https://repo1.maven.org/maven2/'
const FILES = {
  rules: [
    'com/helger/phive/rules/phive-rules-peppol-pint/5.1.4/phive-rules-peppol-pint-5.1.4.jar',
    '788eca4ce42e4fdf6ec33aec7776e3cafcab6d8a5fb9204d5c92a669ac6785ae',
  ],
  saxon: [
    'net/sf/saxon/Saxon-HE/12.5/Saxon-HE-12.5.jar',
    '98c3a91e6e5aaf9b3e2b37601e04b214a6e67098493cdd8232fcb705fddcb674',
  ],
  resolver: [
    'org/xmlresolver/xmlresolver/5.2.2/xmlresolver-5.2.2.jar',
    'efc92bd7ed32b3e57095e0b3e872051ccfbbdcc980831ef33e89e38161a85222',
  ],
} as const
const RULES = 'external/schematron/pint-ae/2026.11/billing/'
const SHEETS = ['PINT-UBL-validation-preprocessed.xslt', 'PINT-jurisdiction-aligned-rules.xslt']

const dir = path.resolve(import.meta.dirname, '../.data/einvoice')
mkdirSync(dir, { recursive: true })

async function fetched(name: keyof typeof FILES): Promise<string> {
  const [from, sha256] = FILES[name]
  const file = path.join(dir, path.basename(from))
  const sum = () => createHash('sha256').update(readFileSync(file)).digest('hex')
  if (!existsSync(file) || sum() !== sha256) {
    const response = await fetch(MAVEN + from)
    if (!response.ok) throw new Error(`${from}: ${response.status}`)
    writeFileSync(file, Buffer.from(await response.arrayBuffer()))
    if (sum() !== sha256) throw new Error(`${from} is not the file this check was written against`)
  }
  return file
}

const [rules, saxon, resolver] = [await fetched('rules'), await fetched('saxon'), await fetched('resolver')]
execFileSync('jar', ['xf', rules, ...SHEETS.map((s) => RULES + s)], { cwd: dir })

/** The ids of the rules a file breaks. */
function broken(file: string): string[] {
  return SHEETS.flatMap((sheet) => {
    const report = execFileSync(
      'java',
      [
        '-cp',
        `${saxon}${path.delimiter}${resolver}`,
        'net.sf.saxon.Transform',
        `-s:${file}`,
        `-xsl:${path.join(dir, RULES, sheet)}`,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 },
    )
    // The stylesheet ran: a report with no rule in it would pass by saying nothing.
    if (!report.includes('fired-rule')) throw new Error(`${sheet} checked nothing in ${file}`)
    return [...report.matchAll(/<svrl:failed-assert[^>]*?\sid="([^"]+)"/g)].map((m) => m[1] as string)
  })
}

const line = (name: string, amountFils: number, extra: object = {}) => ({
  lineId: randomUUID(),
  menuItemId: null,
  name,
  nameAr: null,
  type: 'food' as const,
  qty: 1000,
  soldBy: 'portion' as const,
  unitPriceFils: amountFils,
  options: [],
  grossFils: amountFils,
  discountFils: 0,
  amountFils,
  vatCategory: 'S' as 'S' | 'Z' | 'O',
  chargeable: true,
  ...extra,
})
const profile = (change: object = {}) => ({
  vatBp: 500,
  serviceChargeBp: 0,
  municipalityFeeBp: 0,
  feeOnServiceCharge: false,
  vatOnFee: false,
  priceBasis: 'all_inclusive' as const,
  ...change,
})
const settings = {
  licenceAuthority: 'Dubai Economy',
  itemType: 'S' as 'G' | 'S' | 'B',
  itemCode: '996331',
  tin: null as string | null,
  iban: 'AE070331234567890123456',
}
const seller = {
  name: 'Palm LLC',
  trn: '100000000000003' as string | null,
  tradeLicenceNo: 'TL-1',
  address: 'Marina Walk 1',
  emirate: 'DXB',
}
const buyer = { name: 'Creek Offices LLC', trn: '100000000000103', address: 'Creek Road 2', emirate: 'DXB' }
const licensed = { tradeLicenceNo: 'TL-9', licenceAuthority: 'Dubai Economy' }

interface Case {
  lines: ReturnType<typeof line>[]
  profile?: object
  method?: string
  buyer?: object
  seller?: object
  settings?: object
  rounding?: number
  credit?: boolean
}

function written(name: string, o: Case): string {
  const feeProfile = profile(o.profile)
  const t = taxDocument(o.lines, feeProfile, o.rounding ?? 0)
  const invoice = {
    id: randomUUID(),
    number: 'B1-000001',
    businessDay: '2027-01-01',
    buyer: o.buyer ?? buyer,
    feeProfile,
    lines: t.lines,
    totals: t.totals,
    payments: [
      { paymentId: randomUUID(), method: o.method ?? 'card', amountFils: t.totals.totalFils, tipFils: 0 },
    ],
  }
  const document = o.credit
    ? {
        ...invoice,
        id: randomUUID(),
        number: 'B1-CN-000001',
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
      }
    : invoice
  // The invoice as the builder needs it; the fields a printed one also has play no part.
  const data = buildEInvoice({
    document: document as never,
    invoice: invoice as never,
    vatBreakdown: t.vatBreakdown,
    seller: { ...seller, ...o.seller },
    settings: { ...settings, ...o.settings },
  })
  const missing = checkEInvoice(data)
  if (missing.length) throw new Error(`${name} is not ready to send: ${JSON.stringify(missing)}`)
  const file = path.join(dir, `${name}.xml`)
  writeFileSync(file, toUbl(data))
  return file
}

const CASES: Record<string, Case> = {
  plain: { lines: [line('Lunch', 10_500), line('Juice', 2_100)] },
  service_and_fee: {
    lines: [line('Lunch', 12_345), line('Fish by weight', 9_999, { qty: 437_000, soldBy: 'weight' })],
    profile: { serviceChargeBp: 1000, municipalityFeeBp: 700, vatOnFee: true, feeOnServiceCharge: true },
  },
  fee_outside_vat: { lines: [line('Lunch', 12_345)], profile: { municipalityFeeBp: 700 } },
  cash_rounding: { lines: [line('Tea', 1_260)], method: 'cash', rounding: -10 },
  transfer: { lines: [line('Catering', 500_000)], method: 'bank_transfer' },
  credit_note: { lines: [line('Lunch', 10_500)], credit: true },
  goods: { lines: [line('Cake', 10_500)], settings: { itemType: 'G', itemCode: '19059090' } },
  buyer_without_trn: {
    lines: [line('Lunch', 10_500)],
    buyer: { name: 'Small Office', address: 'Creek Road 2', emirate: 'DXB', ...licensed },
  },
  unregistered_seller: {
    lines: [line('Lunch', 10_000, { vatCategory: 'O' })],
    profile: { vatBp: 0 },
    seller: { trn: null },
    settings: { tin: '1000000000' },
    buyer: { ...buyer, ...licensed },
  },
  zero_rated: { lines: [line('Lunch', 10_500), line('Export', 5_000, { vatCategory: 'Z' })] },
}

let failed = 0
for (const [name, o] of Object.entries(CASES)) {
  const ids = broken(written(name, o))
  process.stdout.write(`${ids.length ? 'FAIL' : 'ok  '} ${name} ${ids.join(' ')}\n`)
  failed += ids.length
}
// A file that is wrong must be caught, or the run above proves nothing.
const wrong = path.join(dir, 'broken.xml')
writeFileSync(
  wrong,
  readFileSync(written('to_break', CASES.plain as Case), 'utf8').replace(/<cbc:ID>[^<]*<\/cbc:ID>/, ''),
)
const caught = broken(wrong)
process.stdout.write(
  `${`${caught.length ? 'ok  ' : 'FAIL'} a broken file is caught: ${caught.slice(0, 3).join(' ')}`}\n`,
)
if (failed || !caught.length) process.exit(1)
