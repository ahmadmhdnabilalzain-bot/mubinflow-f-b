/**
 * Gives the demo restaurant two years of a busy venue behind it, to find what gets slow. The week that `pnpm seed`
 * played through the application is copied back in time, several times for each week, with new ids.
 *
 *   node scripts/history.ts --from mubinflow_demo --to mubinflow_history [--weeks 104] [--per-week 8]
 *
 * --from must hold the demo (`pnpm seed` with MF_DATABASE_URL pointing at it) and nobody may be connected to it.
 * The result is for measuring only: totals kept by triggers, such as stock on hand, stay as the demo left them.
 */
import { parseArgs } from 'node:util'
import { createDatabase } from '../apps/api/src/platform/db.ts'
import { migrate } from '../apps/api/src/platform/migrate.ts'

const { values } = parseArgs({
  options: {
    from: { type: 'string', default: 'mubinflow_demo' },
    to: { type: 'string', default: 'mubinflow_history' },
    weeks: { type: 'string', default: '104' },
    'per-week': { type: 'string', default: '8' },
  },
})
const weeks = Number(values.weeks)
const perWeek = Number(values['per-week'])
const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
const url = (name: string) => `postgres://mubinflow:mubinflow@${host}/${name}`
const say = (text: string) => process.stdout.write(`${text}\n`)

/** Grows with sales: copied for every one of the busy weeks' shares. */
const SALES = [
  'ordering.guest_order',
  'ordering.order_table',
  'ordering.order_line',
  'ordering.discount',
  'ordering.guest_check',
  'ordering.check_item',
  'ordering.check_payment',
  'ordering.ticket',
  'ordering.ticket_line',
  'payments.attempt',
  'payments.payment',
  'payments.receipt',
  // The card company pays out what was sold, so each copy of the sales has its payouts.
  'payments.settlement',
  'payments.settlement_item',
  'tax.invoice',
  'tax.invoice_line',
  'ledger.entry',
  'ledger.line',
  'people.sale',
  'stock.movement',
  'stock.sale_line',
  'compliance.sent_line',
  'guests.invoice_fact',
  'guests.loyalty_entry',
  'guests.presence',
  'guests.expected',
  'reservations.reservation',
  'reservations.occupancy',
  'reservations.reminder',
  'inbox.booking',
  'inbox.visit',
  'inbox.thread',
  'inbox.message',
  'platform.audit',
  'platform.notification',
  'platform.event',
  'platform.event_delivery',
]
/** Happens by the calendar, whatever is sold: copied once for every week. */
const WEEKLY = [
  'payments.shift',
  'payments.cash_movement',
  'tax.purchase',
  'people.shift',
  'compliance.safety_log',
  'compliance.batch',
  'purchasing.order',
  'purchasing.order_line',
  'purchasing.receipt',
  'purchasing.receipt_line',
  'purchasing.bill',
  'purchasing.bill_line',
  'purchasing.price',
  'stock.price',
  'stock.batch',
]
/** New faces: copied for every fourth week, so that there are thousands of guests who mostly come back. */
const PEOPLE = ['guests.guest', 'guests.phone', 'guests.habit', 'guests.consent']

interface Column {
  name: string
  type: string
}

const admin = createDatabase(url('postgres'), 1)
await admin.pool.query(`drop database if exists "${values.to}" with (force)`)
await admin.pool.query(`create database "${values.to}" template "${values.from}"`)
await admin.db.destroy()

// The demo may have been made before the newest migrations.
await migrate(url(values.to), `postgres://mubinflow_app:mubinflow_app@${host}/${values.to}`)
const { db, pool } = createDatabase(url(values.to), 1)
const client = await pool.connect()
// Foreign keys and triggers are off while copying: the rows are copies of rows that passed them.
await client.query(`set session_replication_role = replica`)
await client.query(`set synchronous_commit = off`)

const columnsOf = async (table: string): Promise<Column[]> => {
  const [schema, name] = table.split('.')
  const { rows } = await client.query<{ column_name: string; data_type: string }>(
    `select column_name, data_type from information_schema.columns
     where table_schema = $1 and table_name = $2 and is_generated = 'NEVER' order by ordinal_position`,
    [schema, name],
  )
  return rows.map((r) => ({ name: r.column_name, type: r.data_type }))
}

const groups = [
  { tables: SALES, copies: weeks * perWeek, week: `((k - 1) / ${perWeek} + 1)` },
  { tables: WEEKLY, copies: weeks, week: 'k' },
  { tables: PEOPLE, copies: Math.floor(weeks / 4), week: '(k * 4)' },
]

await client.query('create temporary table copied (id uuid primary key, grp int not null)')
// A new id for the copy of a row, the same wherever that row is pointed at. Ids start with the time they were made,
// and lists are sorted by them, so the copy's starts with that time moved back by as much as the row is.
await client.query(`create function pg_temp.renamed(old uuid, copy int, week int) returns uuid language sql immutable as $$
  select (lpad(to_hex(greatest(0, ('x' || left(replace(old::text, '-', ''), 12))::bit(48)::bigint - week::bigint * 604800000)), 12, '0')
    || '7' || substr(m, 14, 3) || '8' || substr(m, 18, 3) || substr(m, 21, 12))::uuid
  from (select md5(old::text || '/' || copy) as m) h $$`)
const present: { table: string; columns: Column[]; copies: number; week: string; group: number }[] = []
for (const [g, group] of groups.entries()) {
  for (const table of group.tables) {
    const columns = await columnsOf(table)
    if (columns.length === 0) {
      say(`  (no table ${table})`)
      continue
    }
    await client.query(`create temporary table "week ${table}" as select * from ${table}`)
    if (columns.some((c) => c.name === 'id' && c.type === 'uuid')) {
      await client.query(`insert into copied select id, ${g} from "week ${table}" on conflict do nothing`)
    }
    present.push({ table, columns, copies: group.copies, week: group.week, group: g })
  }
}
await client.query('analyze copied')

/**
 * The same id for a row pointed at from another group: which copy of it belongs to this row's week. A sale points at
 * the guest and the delivery of its week, a week's payout at the first sales of its week.
 */
function pointer(column: string, week: string, own: number): string {
  const target = (g: number) => {
    const [copy, its] =
      g === own
        ? ['k', week]
        : g === 0
          ? [`((${week} - 1) * ${perWeek} + 1)`, week]
          : g === 1
            ? [week, week]
            : [`((${week} - 1) / 4 + 1)`, `(((${week} - 1) / 4 + 1) * 4)`]
    return `pg_temp.renamed(${column}, ${copy}, ${its})`
  }
  return `case (select grp from copied where id = ${column}) when 0 then ${target(0)} when 1 then ${target(1)} when 2 then ${target(2)} else ${column} end`
}

function expression(table: string, { name, type }: Column, week: string, group: number): string {
  const column = `s."${name}"`
  if (type === 'uuid') {
    if (name === 'company_id' || name === 'branch_id') return column
    if (name === 'id') return `pg_temp.renamed(${column}, k, ${week})`
    // What a movement came from must differ from copy to copy, also where it was not copied itself.
    if (name === 'source_id') {
      return `case when ${column} in (select id from copied) then ${pointer(column, week, group)} else pg_temp.renamed(${column}, k, ${week}) end`
    }
    return pointer(column, week, group)
  }
  if (type === 'date') return `${column} - (7 * ${week})::int`
  if (type === 'timestamp with time zone') return `${column} - make_interval(days => (7 * ${week})::int)`
  if (name === 'source_key') {
    return `case when ${column} ~ '^[0-9a-f-]{36}$' and ${column}::uuid in (select id from copied)
      then ${pointer(`${column}::uuid`, week, group)}::text else ${column} || '/' || k end`
  }
  // Numbers that must stay unlike each other.
  if (['tax.invoice', 'payments.receipt'].includes(table) && name === 'number') return `${column} || '-' || k`
  if (['number_key', 'dedupe_key', 'request_key'].includes(name)) return `${column} || '-' || k`
  if (table === 'guests.phone' && name === 'number') return `${column} || k`
  // Nothing from a past week is still going on.
  if (name === 'status' && table === 'ordering.guest_order')
    return `case ${column} when 'open' then 'closed' else ${column} end`
  if (name === 'status' && table === 'ordering.guest_check')
    return `case ${column} when 'open' then 'void' else ${column} end`
  if (name === 'status' && table === 'payments.shift')
    return `case ${column} when 'open' then 'closed' else ${column} end`
  if (name === 'status' && table === 'platform.event_delivery') return `'done'`
  return column
}

let total = 0
const from = Date.now()
for (const { table, columns, copies, week, group } of present) {
  const select = columns.map((c) => {
    const made = expression(table, c, week, group)
    // A table that is still taken in a past week was left long ago.
    if (table === 'ordering.order_table' && c.name === 'released_at') {
      return `coalesce(${made}, now() - make_interval(days => (7 * ${week})::int))`
    }
    return made
  })
  const { rowCount } = await client.query(
    `insert into ${table} (${columns.map((c) => `"${c.name}"`).join(', ')})
     select ${select.join(', ')} from "week ${table}" s cross join generate_series(1, ${copies}) k
     on conflict do nothing`,
  )
  total += rowCount ?? 0
  say(`  ${table.padEnd(28)} ${rowCount}`)
}
await client.query('reset session_replication_role')

// A venue gets paid by the card company within days and files its VAT every quarter: without that, two years of
// money and invoices would all still be waiting, which no real venue has.
await client.query(`
  with waiting as (
    select p.id, p.company_id, p.method, p.business_day, p.amount_fils + p.tip_fils as fils
    from payments.payment p
    where p.method in ('card', 'online') and p.business_day < (select max(business_day) - 3 from payments.payment)
      and not exists (select 1 from payments.settlement_item i where i.item_id = p.id)
  ), days as (
    select gen_random_uuid() as id, company_id, method, business_day, sum(fils)::int as fils
    from waiting group by company_id, method, business_day
  ), made as (
    insert into payments.settlement (id, company_id, method, provider, date, gross_fils, fee_fils, fee_vat_fils, net_fils)
    select id, company_id, method, 'Creek Bank cards', business_day + 2, fils, 0, 0, fils from days
  )
  insert into payments.settlement_item (id, company_id, settlement_id, item_id)
  select gen_random_uuid(), w.company_id, d.id, w.id from waiting w join days d using (company_id, method, business_day)`)
await client.query(`
  with quarters as (
    select gen_random_uuid() as id, company_id, q::date as first, (q + interval '3 months - 1 day')::date as last
    from (select distinct company_id, date_trunc('quarter', business_day) as q from tax.invoice) i
    where q + interval '4 months' < (select max(business_day) from tax.invoice)
  ), made as (
    insert into tax.vat_return (id, company_id, period_from, period_to, filed_at, snapshot, net_fils)
    select id, company_id, first, last, last + 20, '{}', 0 from quarters
    on conflict do nothing returning id
  ), sources as (
    select company_id, 'invoice' as type, id, business_day as day from tax.invoice
    union all select company_id, source_type, source_id, date from tax.purchase
  )
  insert into tax.vat_return_item (id, company_id, vat_return_id, source_type, source_id)
  select gen_random_uuid(), s.company_id, q.id, s.type, s.id
  from sources s join quarters q on q.company_id = s.company_id and s.day between q.first and q.last
  on conflict do nothing`)
// Copied with triggers off, so the totals are worked out from what was copied.
await client.query(`select set_config('app.system', 'on', false)`)
await client.query('select ledger.recount_months()')
await client.query('analyze')
client.release()
const { rows } = await pool.query(
  `select pg_size_pretty(pg_database_size(current_database())) as size, (select count(*) from tax.invoice) as invoices,
     (select min(business_day) from tax.invoice) as first`,
)
say(
  `${total} rows in ${Math.round((Date.now() - from) / 1_000)} s. ${rows[0].invoices} invoices since ${rows[0].first}, ${rows[0].size}`,
)
await db.destroy()
