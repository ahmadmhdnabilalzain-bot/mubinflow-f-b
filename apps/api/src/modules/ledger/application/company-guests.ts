import type { AccountMonth, AccountPerson, AccountPersonInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { monthRange } from '../domain/periods.ts'
import { within } from './accounts.ts'

const peopleOf = (ctx: Ctx, accountId?: string) => {
  const select = ctx.tx
    .selectFrom('ledger.accountPerson')
    .select(['id', 'accountId', 'name', 'reference', 'monthlyLimitFils', 'active'])
    .orderBy('name')
    .orderBy('id')
  return (accountId ? select.where('accountId', '=', accountId) : select).execute()
}

/**
 * What each person has signed in a calendar month, refunds taken off. A venue's own server counts the bills of its own
 * venue: a limit used in two venues is held exactly in the cloud.
 */
async function signed(ctx: Ctx, month: string, accountId?: string): Promise<Map<string, number>> {
  const { from, to } = monthRange(month)
  const { rows } = await sql<{ personId: string; fils: number }>`
    select s.person_id, sum(c.amount_fils)::bigint as fils
      from ledger.charge c
      join ledger.charge s on s.payment_id = c.payment_id and s.source_type = 'sale'
     where c.source_type in ('sale', 'refund') and s.person_id is not null
       and s.date between ${from}::date and ${to}::date
       and (${accountId ?? null}::uuid is null or c.account_id = ${accountId ?? null}::uuid)
     group by s.person_id`.execute(ctx.tx)
  return new Map(rows.map((r) => [r.personId, r.fils]))
}

export async function accountPeople(ctx: Ctx, accountId: string): Promise<AccountPerson[]> {
  within(ctx, 'ledger.receivables', null)
  return (await peopleOf(ctx, accountId)).map(({ accountId: _, ...p }) => p)
}

export async function saveAccountPerson(
  ctx: Ctx,
  accountId: string,
  personId: string,
  input: AccountPersonInput,
): Promise<void> {
  within(ctx, 'ledger.receivables', null)
  const account = await ctx.tx
    .selectFrom('ledger.houseAccount')
    .select('id')
    .where('id', '=', accountId)
    .executeTakeFirst()
  if (!account) throw notFound('Account')
  const values = {
    name: input.name,
    reference: input.reference ?? null,
    monthlyLimitFils: input.monthlyLimitFils,
    active: input.active,
  }
  await ctx.tx
    .insertInto('ledger.accountPerson')
    .values({ id: personId, companyId: ctx.companyId, accountId, ...values })
    // A person stays with the account they were added to.
    .onConflict((c) =>
      c.column('id').doUpdateSet(values).where('ledger.accountPerson.accountId', '=', accountId),
    )
    .execute()
  await ctx.audit('ledger.account_person_saved', {
    entity: 'house_account',
    entityId: accountId,
    details: { name: input.name, monthlyLimitFils: input.monthlyLimitFils, active: input.active },
  })
  await ctx.live('ledger', { branchId: null })
}

/** People a till can name when it puts a bill on an account, with what each may still sign this month. */
export async function peopleForTill(ctx: Ctx, today: string) {
  const people = await peopleOf(ctx)
  const used = people.length ? await signed(ctx, today.slice(0, 7)) : new Map<string, number>()
  return (accountId: string) => {
    const theirs = people.filter((p) => p.accountId === accountId)
    return {
      // Once anybody is named, only the named may sign, also when all of them are switched off.
      named: theirs.length > 0,
      people: theirs
        .filter((p) => p.active)
        .map((p) => ({
          id: p.id,
          name: p.name,
          leftFils:
            p.monthlyLimitFils === null ? null : Math.max(0, p.monthlyLimitFils - (used.get(p.id) ?? 0)),
        })),
    }
  }
}

/** Refuses a signature that is not a named person's, or that passes their month. The caller holds the account's lock. */
export async function checkSigner(
  ctx: Ctx,
  accountId: string,
  personId: string | null | undefined,
  amountFils: number,
  date: string,
): Promise<string | null> {
  const people = await peopleOf(ctx, accountId)
  if (people.length === 0) return null
  const person = people.find((p) => p.id === personId && p.active)
  if (!person) throw invalid('person_required', 'Say who of this company is signing')
  if (person.monthlyLimitFils !== null) {
    const used = (await signed(ctx, date.slice(0, 7), accountId)).get(person.id) ?? 0
    if (used + amountFils > person.monthlyLimitFils) {
      throw conflict('over_person_limit', 'More than this person may sign this month', {
        availableFils: Math.max(0, person.monthlyLimitFils - used),
      })
    }
  }
  return person.id
}

/**
 * The month of one account for the company: who signed what, on which invoice. The invoices are the tax invoices
 * already given; this list is not another one.
 */
export async function accountMonth(ctx: Ctx, accountId: string, month: string): Promise<AccountMonth> {
  within(ctx, 'ledger.receivables', null)
  const account = await ctx.tx
    .selectFrom('ledger.houseAccount')
    .select(['name', 'nameAr', 'trn'])
    .where('id', '=', accountId)
    .executeTakeFirst()
  if (!account) throw notFound('Account')
  const { from, to } = monthRange(month)
  const { rows } = await sql<{
    date: string
    invoiceNumber: string | null
    number: string
    personId: string | null
    amountFils: number
    kind: 'sale' | 'refund'
  }>`
    select c.date::text as date, coalesce(c.invoice_number, s.invoice_number) as invoice_number, c.number,
           coalesce(s.person_id, c.person_id) as person_id, c.amount_fils, c.source_type as kind
      from ledger.charge c
      left join ledger.charge s on c.source_type = 'refund' and s.payment_id = c.payment_id and s.source_type = 'sale'
     where c.account_id = ${accountId} and c.source_type in ('sale', 'refund')
       and c.date between ${from}::date and ${to}::date
     order by c.date, c.created_at, c.id`.execute(ctx.tx)
  const people = await peopleOf(ctx, accountId)
  const of = new Map(people.map((p) => [p.id, p]))
  const sums = new Map<string | null, { count: number; amountFils: number }>()
  for (const row of rows) {
    const sum = sums.get(row.personId) ?? { count: 0, amountFils: 0 }
    sum.count += row.kind === 'sale' ? 1 : 0
    sum.amountFils += row.amountFils
    sums.set(row.personId, sum)
  }
  return {
    account,
    month,
    from,
    to,
    people: [...sums]
      .map(([id, sum]) => ({
        name: (id && of.get(id)?.name) || null,
        reference: (id && of.get(id)?.reference) || null,
        limitFils: (id ? of.get(id)?.monthlyLimitFils : null) ?? null,
        ...sum,
      }))
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    lines: rows.map((r) => ({
      date: r.date,
      invoiceNumber: r.invoiceNumber,
      number: r.number,
      person: (r.personId && of.get(r.personId)?.name) || null,
      amountFils: r.amountFils,
    })),
    totalFils: rows.reduce((s, r) => s + r.amountFils, 0),
  }
}
