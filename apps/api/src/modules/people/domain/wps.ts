import { type Fils, formatAed } from '@mubinflow/core'

/**
 * The salary information file (SIF) of the Wages Protection System, in the layout that payroll vendors agree on.
 * No official specification was seen (docs/research/02, 1.5): the bank or exchange house must accept a first
 * file before it is relied on.
 */
export interface WpsEmployee {
  staffId: string
  name: string
  personId: string | null
  routingCode: string | null
  /** IBAN or WPS salary card number. */
  account: string | null
  startDate: string
  endDate: string
  days: number
  fixedFils: Fils
  variableFils: Fils
  unpaidDays: number
}

export interface WpsEmployer {
  employerId: string | null
  routingCode: string | null
  reference: string | null
}

export type WpsProblem = {
  staffId: string | null
  name: string | null
  code: 'employer_id' | 'employer_bank' | 'person_id' | 'bank_code' | 'account' | 'iban_check' | 'empty'
}

/** ISO 7064 check of an IBAN. */
export function ibanIsValid(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  return BigInt(digits) % 97n === 1n
}

export function wageFile(
  employer: WpsEmployer,
  employees: readonly WpsEmployee[],
  month: string,
  now: Date,
): { fileName: string | null; content: string | null; problems: WpsProblem[] } {
  const problems: WpsProblem[] = []
  const general = (code: WpsProblem['code']) => problems.push({ staffId: null, name: null, code })
  if (!employer.employerId) general('employer_id')
  if (!employer.routingCode) general('employer_bank')
  const paid = employees.filter((e) => e.fixedFils + e.variableFils > 0)
  if (paid.length === 0) general('empty')
  for (const e of paid) {
    const add = (code: WpsProblem['code']) => problems.push({ staffId: e.staffId, name: e.name, code })
    if (!e.personId) add('person_id')
    if (!e.routingCode) add('bank_code')
    if (!e.account) add('account')
    else if (e.account.startsWith('AE') && !ibanIsValid(e.account)) add('iban_check')
  }
  if (problems.length > 0 || !employer.employerId || !employer.routingCode) {
    return { fileName: null, content: null, problems }
  }
  const uae = new Date(now.getTime() + 240 * 60_000).toISOString()
  const date = uae.slice(0, 10)
  const time = uae.slice(11, 13) + uae.slice(14, 16)
  const total = paid.reduce((sum, e) => sum + e.fixedFils + e.variableFils, 0)
  const lines = paid.map((e) =>
    [
      'EDR',
      (e.personId as string).padStart(14, '0'),
      e.routingCode,
      e.account,
      e.startDate,
      e.endDate,
      e.days,
      formatAed(e.fixedFils),
      formatAed(e.variableFils),
      e.unpaidDays,
    ].join(','),
  )
  lines.push(
    [
      'SCR',
      employer.employerId,
      employer.routingCode,
      date,
      time,
      month.slice(5) + month.slice(0, 4),
      paid.length,
      formatAed(total),
      'AED',
      (employer.reference ?? '').replace(/[,\r\n]/g, ' '),
    ].join(','),
  )
  return {
    fileName: `${employer.employerId}${date.slice(2).replaceAll('-', '')}${time}${uae.slice(17, 19)}.SIF`,
    content: `${lines.join('\r\n')}\r\n`,
    problems: [],
  }
}
