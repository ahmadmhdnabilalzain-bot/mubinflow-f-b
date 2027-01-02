import { csvCell } from '@mubinflow/core'

/**
 * The FTA Audit File (FAF) for VAT: one CSV with the company, purchases, sales and general ledger. The layout follows
 * Appendix 5 of the FTA's requirements for tax accounting software as reproduced by others: the official document could
 * not be opened, so a tax agent has to confirm it (docs/modules/tax.md).
 */

export const FAF_VERSION = 'FAFv1.0.0'

export interface FafCompany {
  nameEn: string
  nameAr: string | null
  trn: string | null
  from: string
  to: string
  createdOn: string
}

export interface FafPurchase {
  supplier: string
  trn: string | null
  date: string
  number: string
  /** Same for all lines of one document. */
  transaction: string
  line: number
  description: string
  netFils: number
  vatFils: number
  /** SR standard rate, RC declared by the buyer. */
  code?: 'SR' | 'RC'
}

export interface FafSupply {
  customer: string
  trn: string | null
  date: string
  number: string
  transaction: string
  line: number
  description: string
  netFils: number
  vatFils: number
  /** SR standard rate, ZR zero rate, EX exempt, OA outside the scope. */
  code: 'SR' | 'ZR' | 'EX' | 'OA'
}

export interface FafLedgerRow {
  date: string
  accountCode: string
  accountName: string
  description: string
  transaction: string
  sourceDocument: string
  sourceType: string
  debitFils: number
  creditFils: number
  balanceFils: number
}

/** A field may hold no comma and no line break, and nothing a spreadsheet would run as a formula. */
export function field(value: string | number | null | undefined, max = 250): string {
  const text = String(value ?? '')
    .replace(/[,;\r\n\t"]+/g, ' ')
    .trim()
    .slice(0, max)
  // With no separators or quotes left, this only guards against text a spreadsheet would run.
  return csvCell(text)
}
const amount = (fils: number) => (fils / 100).toFixed(2)
const day = (iso: string) => iso.split('-').reverse().join('-')
const row = (...values: string[]) => values.join(',')
const sum = <T>(rows: readonly T[], pick: (r: T) => number) => rows.reduce((s, r) => s + pick(r), 0)
/** Lines of one document share their transaction, so documents are counted by it. */
const transactions = (rows: readonly { transaction: string }[]) =>
  new Set(rows.map((r) => r.transaction)).size

export function auditCsv(data: {
  company: FafCompany
  purchases: readonly FafPurchase[]
  supplies: readonly FafSupply[]
  ledger: readonly FafLedgerRow[]
}): string {
  const { company, purchases, supplies, ledger } = data
  const lines = [
    'TaxablePersonNameEn,TaxablePersonNameAr,TRN,TaxAgencyName,TAN,TaxAgentName,TAAN,PeriodStart,PeriodEnd,FAFCreationDate,ProductVersion,FAFVersion',
    row(
      field(company.nameEn, 100),
      field(company.nameAr, 100),
      field(company.trn, 15),
      '',
      '',
      '',
      '',
      day(company.from),
      day(company.to),
      day(company.createdOn),
      'MubinFlow F&B',
      FAF_VERSION,
    ),
    '',
    'SupplierName,SupplierCountry,SupplierTRN,InvoiceDate,InvoiceNo,PermitNo,TransactionID,LineNo,ProductDescription,PurchaseValueAED,VATValueAED,TaxCode,FCYCode,PurchaseFCY,VATFCY',
    ...purchases.map((p) =>
      row(
        field(p.supplier, 100),
        'AE',
        field(p.trn, 15),
        day(p.date),
        field(p.number, 50),
        '',
        field(p.transaction, 20),
        String(p.line),
        field(p.description),
        amount(p.netFils),
        amount(p.vatFils),
        p.code ?? 'SR',
        'XXX',
        '0.00',
        '0.00',
      ),
    ),
    'PurchaseTotalAED,VATTotalAED,TransactionCountTotal',
    row(
      amount(sum(purchases, (p) => p.netFils)),
      amount(sum(purchases, (p) => p.vatFils)),
      String(transactions(purchases)),
    ),
    '',
    'CustomerName,CustomerCountry,CustomerTRN,InvoiceDate,InvoiceNo,TransactionID,LineNo,ProductDescription,SupplyValueAED,VATValueAED,TaxCode,Country,FCYCode,SupplyFCY,VATFCY',
    ...supplies.map((s) =>
      row(
        field(s.customer, 100),
        'AE',
        field(s.trn, 15),
        day(s.date),
        field(s.number, 50),
        field(s.transaction, 20),
        String(s.line),
        field(s.description),
        amount(s.netFils),
        amount(s.vatFils),
        s.code,
        '',
        'XXX',
        '0.00',
        '0.00',
      ),
    ),
    'SupplyTotalAED,VATTotalAED,TransactionCountTotal',
    row(
      amount(sum(supplies, (s) => s.netFils)),
      amount(sum(supplies, (s) => s.vatFils)),
      String(transactions(supplies)),
    ),
    '',
    'TransactionDate,AccountID,AccountName,TransactionDescription,Name,TransactionID,SourceDocumentID,SourceType,Debit,Credit,Balance',
    ...ledger.map((g) =>
      row(
        day(g.date),
        field(g.accountCode, 20),
        field(g.accountName, 100),
        field(g.description),
        '',
        field(g.transaction, 20),
        field(g.sourceDocument, 50),
        field(g.sourceType, 20),
        amount(g.debitFils),
        amount(g.creditFils),
        amount(g.balanceFils),
      ),
    ),
    'TotalDebit,TotalCredit,TransactionCountTotal,GLTCurrency',
    row(
      amount(sum(ledger, (g) => g.debitFils)),
      amount(sum(ledger, (g) => g.creditFils)),
      String(transactions(ledger)),
      'AED',
    ),
    '',
  ]
  return lines.join('\r\n')
}
