/**
 * Makes a draft bill out of the rows of text printed on it. Pure. It copies what it finds and checks it by arithmetic;
 * what it cannot tell stays empty for the person to fill in.
 */
import type { ReadBill, ReadLine } from './reading.ts'

const DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'
const plain = (cell: string) =>
  cell
    .normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, (d) => String(DIGITS.indexOf(d) % 10))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',')

const NUMBER = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/
const MONEY = /\.\d{2}$/
const CURRENCY = /^(aed|dhs?|dh|درهم|د\.إ\.?)$/i
const UNIT =
  /^(kg|kgs|kilo|g|gm|gms|l|ltr|litre|ml|pc|pcs|nos|each|ea|box|boxes|case|cs|ctn|carton|pack|pkt|bag|tray|dozen|doz|bottle|btl|can|tin|roll|bunch|كجم|كيلو|حبة|كرتون|علبة|صندوق|لتر)\.?$/i
const STUCK_UNIT = /^(\d+(?:\.\d+)?)(kg|kgs|g|gm|l|ltr|ml|pcs?)$/i

const NET =
  /sub[ -]?total|total\s*(excl|excluding|before)|taxable\s*(amount|value)|net\s*(total|amount)|المجموع\s*(الفرعي|قبل)/i
const WITH_VAT =
  /grand total|total\s*(incl|including|amount|due|payable)|net payable|amount\s*(due|payable)|invoice total|الإجمالي\s*(شامل|المستحق)|المبلغ المستحق/i
const VAT = /\bvat\b|value added tax|ضريبة القيمة|الضريبة/i
const TOTAL = /\btotal\b|الإجمالي|المجموع/i
const REGISTRATION = /\btrn\b|tax\s*reg|registration|الرقم الضريبي|رقم التسجيل/i
const CUSTOMER = /customer|bill(ed)?\s*to|buyer|ship\s*to|sold to|العميل|المشتري/i
const HEADER =
  /\b(description|item|particulars|product|qty|quantity|unit|uom|price|rate|amount|total)\b|الوصف|الصنف|البيان|الكمية|السعر|المبلغ|القيمة/gi
const NOT_A_NAME = /^(tax\s+)?(invoice|bill|receipt|credit note)\b|^فاتورة/i

const amountOf = (token: string): number | null => {
  const t = token.replace(/^(aed|dhs?\.?)\s*/i, '').replace(/\s*(aed|dhs?\.?)$/i, '')
  return NUMBER.test(t) ? Number(t.replace(/,/g, '')) : null
}
const tokensOf = (cells: readonly string[]) => cells.flatMap((c) => c.split(/\s+/)).filter(Boolean)
const close = (a: number, b: number, by = 0.02) => Math.abs(a - b) <= by

/** The last amount of money written on a row. Percentages are not money. */
const lastMoney = (tokens: readonly string[]): number | null => {
  for (const token of [...tokens].reverse()) {
    const value = amountOf(token)
    if (value !== null) return value
  }
  return null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
function dateIn(text: string): string | null {
  const iso = /\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text)
  // In the Emirates the day is written first.
  const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|\d\d)\b/.exec(text)
  const named =
    /\b(\d{1,2})[ -](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ ,-]+(20\d\d|\d\d)\b/i.exec(text)
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : named
      ? [Number(named[3]), MONTHS.indexOf((named[2] ?? '').toLowerCase()) + 1, Number(named[1])]
      : dmy
        ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
        : [0, 0, 0]
  if (!d || !m || m > 12 || d > 31) return null
  const year = y < 100 ? 2_000 + y : y
  const made = new Date(Date.UTC(year, m - 1, d))
  return made.getUTCDate() === d ? made.toISOString().slice(0, 10) : null
}

const trnsIn = (text: string) =>
  [...text.matchAll(/(?<!\d)1\d{2}(?:[ -]?\d){12}(?!\d)/g)].map((m) => m[0].replace(/[ -]/g, ''))

const NUMBERED =
  /(?:invoice|inv\.?|bill)\s*(?:no\.?|number|num\.?|#|ref\.?)\s*[:#.-]?\s*([A-Za-z0-9][\w\-/]*)|(?:رقم الفاتورة|فاتورة رقم)\s*[:：]?\s*([A-Za-z0-9][\w\-/]*)/i

function lineOf(cells: readonly string[], numbered: boolean): ReadLine | null {
  let words: string[]
  let rest: string[]
  const named = cells.findIndex((c) => /\p{L}{2}/u.test(c) && !CURRENCY.test(c) && !UNIT.test(c))
  if (named < 0) return null
  const after = tokensOf(cells.slice(named + 1))
  if (after.some((t) => amountOf(t) !== null)) {
    words = tokensOf([cells[named] ?? ''])
    rest = [...tokensOf(cells.slice(0, named)).slice(numbered ? 1 : 0), ...after]
  } else {
    // One run of text: the figures are at its end.
    const all = tokensOf(cells)
    let from = all.length
    while (from > 0) {
      const t = all[from - 1] ?? ''
      if (amountOf(t) === null && !UNIT.test(t) && !CURRENCY.test(t) && !t.endsWith('%')) break
      from--
    }
    words = all.slice(0, from)
    rest = all.slice(from)
  }
  if (numbered && /^\d{1,3}\.?$/.test(words[0] ?? '')) words = words.slice(1)
  const text = words.join(' ').trim()
  if (!/\p{L}{2}/u.test(text)) return null

  let unit: string | null = null
  const figures: { value: number; money: boolean }[] = []
  for (const token of rest) {
    if (token.endsWith('%') || CURRENCY.test(token)) continue
    const stuck = STUCK_UNIT.exec(token)
    if (UNIT.test(token)) unit ??= token.replace(/\.$/, '')
    else if (stuck) {
      unit ??= stuck[2] ?? null
      figures.push({ value: Number(stuck[1]), money: false })
    } else {
      const value = amountOf(token)
      if (value !== null) figures.push({ value, money: MONEY.test(token) })
    }
  }
  if (!figures.some((f) => f.money)) return null
  const values = figures.map((f) => f.value)
  let quantity: number | null = null
  let net: number | null = null
  let at = -1
  // Quantity times price is the amount.
  for (let k = 2; k < values.length && net === null; k++) {
    for (let i = 0; i < k - 1 && net === null; i++) {
      for (let j = i + 1; j < k; j++) {
        if (figures[k]?.money && close((values[i] ?? 0) * (values[j] ?? 0), values[k] ?? 0)) {
          quantity = values[i] ?? null
          net = values[k] ?? null
          at = k
          break
        }
      }
    }
  }
  let vat: number | null = null
  if (net !== null) {
    vat = values.slice(at + 1).find((v) => close(v, (net ?? 0) * 0.05)) ?? null
  } else {
    const money = figures.filter((f) => f.money).map((f) => f.value)
    const pair = money.flatMap((m) =>
      money.filter((v) => m > 0 && v !== m && close(v, m * 0.05, 0.01)).map((v) => [m, v]),
    )[0]
    net = pair?.[0] ?? money.at(-1) ?? null
    vat = pair?.[1] ?? null
    const first = figures[0]
    if (figures.length > 1 && first && !first.money && Number.isInteger(first.value)) quantity = first.value
  }
  return { text, quantity, unit, netAed: net, vatAed: vat }
}

export function parseBillRows(source: readonly (readonly string[])[]): ReadBill {
  const rows = source.map((cells) => cells.map(plain))
  const out: ReadBill = {
    supplierName: null,
    supplierTrn: null,
    number: null,
    date: null,
    netAed: null,
    vatAed: null,
    totalAed: null,
    lines: [],
  }
  const header = rows.findIndex((cells) => {
    const found = cells.join(' ').match(HEADER) ?? []
    return new Set(found.map((w) => w.toLowerCase())).size >= 2
  })
  const numbered =
    header >= 0 && /(^|\s)(#|s\.?\s?no\.?|sr\.?|sl\.?)(\s|$)/i.test((rows[header] ?? []).join(' '))
  let total: number | null = null
  let dated: string | null = null
  let ended = false
  let customer = false
  rows.forEach((cells, index) => {
    const text = cells.join(' ')
    const tokens = tokensOf(cells)
    // A registration number under "Bill to" is the buyer's own.
    if (CUSTOMER.test(text)) customer = true
    const trns = trnsIn(text)
    if (trns.length > 0 && !customer) out.supplierTrn ??= trns[0] ?? null
    if (trns.length > 0) customer = false
    const number = NUMBERED.exec(text)
    const numberText = number?.[1] ?? number?.[2]
    if (numberText && /\d/.test(numberText)) out.number ??= numberText
    const date = dateIn(text)
    if (date && /date|تاريخ/i.test(text) && !/due|delivery|expiry|الاستحقاق/i.test(text)) out.date ??= date
    if (date) dated ??= date

    if (header >= 0 && index === header) return
    const money = lastMoney(tokens)
    const label = NET.test(text) || WITH_VAT.test(text) || TOTAL.test(text) || VAT.test(text)
    if (
      label &&
      !REGISTRATION.test(text) &&
      money !== null &&
      MONEY.test(
        tokens
          .join(' ')
          .replace(/[^\d. ]/g, '')
          .trim(),
      )
    ) {
      if (NET.test(text)) {
        out.netAed = money
        ended = true
        return
      }
      if (WITH_VAT.test(text)) {
        out.totalAed = money
        ended = true
        return
      }
      if (VAT.test(text) && (ended || /^(total\s+)?vat\b|^value added|^ضريبة|^الضريبة/i.test(text))) {
        out.vatAed = money
        ended = true
        return
      }
      if (TOTAL.test(text) && !VAT.test(text)) {
        total = money
        ended = true
        return
      }
    }
    if (ended || (header >= 0 && index < header) || REGISTRATION.test(text)) return
    const line = lineOf(cells, numbered)
    if (line && out.lines.length < 200) out.lines.push(line)
  })
  out.date ??= dated
  out.totalAed ??= total
  const top = rows.slice(0, header >= 0 ? header : 6)
  out.supplierName =
    top
      .map((cells) => cells[0] ?? '')
      .find(
        (c) =>
          /\p{L}{3}/u.test(c) &&
          !NOT_A_NAME.test(c) &&
          !CUSTOMER.test(c) &&
          !REGISTRATION.test(c) &&
          !c.includes(':'),
      ) ?? null
  return out
}
