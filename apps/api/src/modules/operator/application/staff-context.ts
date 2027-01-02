import { type OperatorCapability, type OperatorRole, operatorCan } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { sql } from 'kysely'
import { type Actor, SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { Ctx } from '../../../platform/context.ts'
import { json, type Tx, withSystem } from '../../../platform/db.ts'
import { forbidden, notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'

export interface Staff {
  id: string
  name: string
  role: OperatorRole
  sessionId: string | null
  /** null: one of the seller's own people. */
  resellerId: string | null
}

/**
 * One piece of work of the seller's staff: a single transaction that sees the seller's own tables, and can step into one
 * company at a time.
 */
export class StaffCtx {
  readonly services: Services
  readonly tx: Tx
  readonly now: Date
  readonly staff: Staff

  constructor(services: Services, tx: Tx, now: Date, staff: Staff) {
    this.services = services
    this.tx = tx
    this.now = now
    this.staff = staff
  }

  newId(): string {
    return newId(this.now.getTime())
  }

  require(capability: OperatorCapability): void {
    if (!operatorCan(this.staff.role, capability)) throw forbidden(`operator.${capability}`)
  }

  /** For what only the seller itself does, never a reseller. */
  requireSeller(capability: OperatorCapability): void {
    this.require(capability)
    if (this.staff.resellerId) throw forbidden(`operator.${capability}`)
  }

  async log(
    action: string,
    about: { companyId?: string; details?: Record<string, unknown> } = {},
  ): Promise<void> {
    await this.tx
      .insertInto('operator.log')
      .values({
        id: this.newId(),
        at: this.now.toISOString(),
        staffId: this.staff.id,
        staffName: this.staff.name,
        action,
        aboutCompanyId: about.companyId ?? null,
        details: json(about.details ?? {}),
      })
      .execute()
  }

  /**
   * Runs work limited to one company, in the same transaction: tenant isolation applies inside, exactly as for the
   * company's own requests. Its activity log shows the member of staff by name.
   */
  async inCompany<T>(
    companyId: string,
    work: (ctx: Ctx) => Promise<T>,
    branchId: string | null = null,
  ): Promise<T> {
    const known = await this.tx
      .selectFrom('identity.company')
      .select('id')
      .where('id', '=', companyId)
      .executeTakeFirst()
    if (!known) throw notFound('Company')
    const actor: Actor = { ...SYSTEM_ACTOR, name: `MubinFlow: ${this.staff.name}` }
    return asCompany(this.tx, companyId, () =>
      work(new Ctx({ tx: this.tx, companyId, branchId, actor, now: this.now, services: this.services })),
    )
  }
}

/** Narrows a transaction that works across companies to one of them, for the length of the work. */
export async function asCompany<T>(tx: Tx, companyId: string, work: () => Promise<T>): Promise<T> {
  await sql`select set_config('app.system', '', true), set_config('app.company_id', ${companyId}, true)`.execute(
    tx,
  )
  const result = await work()
  // Only reached when the work succeeded. A failure ends the whole transaction anyway.
  await sql`select set_config('app.system', 'on', true), set_config('app.company_id', '', true)`.execute(tx)
  return result
}

export function asStaff<T>(
  services: Services,
  now: Date,
  staff: Staff,
  work: (ctx: StaffCtx) => Promise<T>,
): Promise<T> {
  return withSystem(services.db, (tx) => work(new StaffCtx(services, tx, now, staff)))
}
