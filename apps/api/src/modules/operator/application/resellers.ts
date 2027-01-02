import type { Reseller, ResellerInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { hashSecret } from '../../../platform/crypto.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import type { StaffCtx } from './staff-context.ts'

const ok = { ok: true as const }

export async function listResellers(staff: StaffCtx): Promise<Reseller[]> {
  staff.requireSeller('staff')
  const rows = await staff.tx.selectFrom('operator.reseller').selectAll().orderBy('name').execute()
  const customers = await staff.tx
    .selectFrom('operator.customerOf')
    .select(['resellerId', (eb) => eb.fn.countAll<number>().as('count')])
    .groupBy('resellerId')
    .execute()
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    disabled: r.disabledAt !== null,
    customers: Number(customers.find((c) => c.resellerId === r.id)?.count ?? 0),
  }))
}

/** A new reseller with its first owner, who adds the rest of its people. */
export async function createReseller(staff: StaffCtx, input: ResellerInput) {
  staff.requireSeller('staff')
  await sql`select pg_advisory_xact_lock(hashtextextended('operator.staff', 0))`.execute(staff.tx)
  const taken = await staff.tx
    .selectFrom('operator.staff')
    .select('id')
    .where((eb) => eb(eb.fn('lower', ['email']), '=', input.email.toLowerCase()))
    .executeTakeFirst()
  if (taken) throw conflict('email_taken', 'Somebody already uses this email')
  const id = staff.newId()
  await staff.tx.insertInto('operator.reseller').values({ id, name: input.name }).execute()
  await staff.tx
    .insertInto('operator.staff')
    .values({
      id: staff.newId(),
      name: input.ownerName,
      email: input.email,
      role: 'owner',
      resellerId: id,
      passwordHash: await hashSecret(input.password, staff.services.config.scryptCost),
    })
    .execute()
  await staff.log('reseller_added', { details: { name: input.name, email: input.email } })
  return { id }
}

/** Ends a reseller: its people cannot sign in any more, and its customers buy from the seller from now on. */
export async function endReseller(staff: StaffCtx, id: string) {
  staff.requireSeller('staff')
  const ended = await staff.tx
    .updateTable('operator.reseller')
    .set({ disabledAt: staff.now.toISOString() })
    .where('id', '=', id)
    .where('disabledAt', 'is', null)
    .returning('name')
    .executeTakeFirst()
  if (!ended) throw notFound('Reseller')
  const people = await staff.tx
    .updateTable('operator.staff')
    .set({ disabledAt: staff.now.toISOString() })
    .where('resellerId', '=', id)
    .returning('id')
    .execute()
  await staff.tx
    .updateTable('platform.session')
    .set({ revokedAt: staff.now.toISOString() })
    .where('kind', '=', 'operator')
    .where(
      'subjectId',
      'in',
      people.map((p) => p.id),
    )
    .where('revokedAt', 'is', null)
    .execute()
  await staff.tx.deleteFrom('operator.customerOf').where('resellerId', '=', id).execute()
  await staff.log('reseller_ended', { details: { name: ended.name } })
  return ok
}
