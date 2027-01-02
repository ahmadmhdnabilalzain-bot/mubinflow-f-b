/** After the evening: is everything there that the server said yes to, and nothing twice? */
import type { createDatabase } from '../../apps/api/src/platform/db.ts'

type Pool = ReturnType<typeof createDatabase>['pool']

import type { Promised } from './evening.ts'

export interface Finding {
  what: string
  ok: boolean
  detail: string
}

/** Waits until every announcement has been dealt with. Returns how long that took. */
export async function drain(pool: Pool, seconds = 120): Promise<{ ms: number; left: number }> {
  const from = Date.now()
  for (;;) {
    const { rows } = await pool.query(
      `select count(*)::int as n from platform.event_delivery where status = 'pending'`,
    )
    const left = rows[0].n as number
    if (left === 0 || Date.now() - from > seconds * 1_000) return { ms: Date.now() - from, left }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

export async function check(pool: Pool, companyId: string, promised: Promised): Promise<Finding[]> {
  const findings: Finding[] = []
  const number = async (text: string, values: unknown[] = [companyId]) =>
    Number((await pool.query(text, values)).rows[0]?.n ?? 0)
  const none = async (what: string, text: string) => {
    const n = await number(text)
    findings.push({ what, ok: n === 0, detail: `${n} found` })
  }

  const lines = await pool.query(
    `select order_id as id, count(*)::int as n from ordering.order_line
     where company_id = $1 and state not in ('removed', 'cancelled') group by order_id`,
    [companyId],
  )
  const have = new Map<string, number>(lines.rows.map((r) => [r.id, r.n]))
  const wrong = [...promised.lines].filter(([id, n]) => have.get(id) !== n)
  findings.push({
    what: 'Every dish the server accepted is on its order, once',
    ok: wrong.length === 0 && have.size === promised.lines.size,
    detail: `${[...promised.lines.values()].reduce((a, b) => a + b, 0)} dishes on ${promised.lines.size} orders, ${wrong.length} orders differ`,
  })

  const invoices = await pool.query(
    `select order_id as id, sum(total_fils - rounding_fils)::int as total, count(*)::int as n from tax.invoice
     where company_id = $1 group by order_id`,
    [companyId],
  )
  const billed = new Map<string, number>(invoices.rows.map((r) => [r.id, r.total]))
  const unpaid = [...promised.paid].filter(([id, fils]) => billed.get(id) !== fils)
  findings.push({
    what: 'Every paid order has its tax invoice for the money taken',
    ok: unpaid.length === 0 && billed.size === promised.paid.size,
    detail: `${promised.paid.size} paid orders, ${billed.size} invoiced, ${unpaid.length} differ`,
  })
  await none(
    'No bill was invoiced twice',
    `select count(*) as n from (select check_id from tax.invoice where company_id = $1 group by check_id having count(*) > 1) d`,
  )
  await none(
    'Every payment belongs to an invoice',
    `select count(*) as n from payments.payment where company_id = $1 and purpose = 'check' and invoice_id is null`,
  )
  await none(
    'Invoice numbers have no gaps in any branch',
    `select count(*) as n from (
       select branch_id from tax.invoice where company_id = $1 group by branch_id
       having count(*) <> max(substring(number from '[0-9]+$')::int) - min(substring(number from '[0-9]+$')::int) + 1) d`,
  )
  await none(
    'Money taken is the money invoiced',
    `select count(*) as n from (
       select 1 where (select coalesce(sum(amount_fils), 0) from payments.payment where company_id = $1 and purpose = 'check')
                  <> (select coalesce(sum(total_fils), 0) from tax.invoice where company_id = $1)) d`,
  )
  await none(
    'The trial balance is even',
    `select count(*) as n from (select 1 from ledger.line where company_id = $1
       having coalesce(sum(debit_fils), 0) <> coalesce(sum(credit_fils), 0)) d`,
  )
  await none(
    'Every invoice is in the books',
    `select count(*) as n from tax.invoice i where i.company_id = $1 and not exists
       (select 1 from ledger.entry e where e.company_id = $1 and e.source_key = i.id::text)`,
  )
  await none(
    'No announcement was given up on or left waiting',
    `select count(*) as n from platform.event_delivery where company_id = $1 and status <> 'done'`,
  )
  return findings
}
