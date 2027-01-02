import type {
  ChoosePlanInput,
  CustomerDetail,
  CustomerSummary,
  NewCustomer,
  OpenCharge,
  PaymentInput,
  PlanPrice,
  RestoreDrills,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { Database } from '../../../platform/db.ts'
import { drills } from '../../../platform/drills.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import { createCompany, getCompany, listBranches, ownerOf } from '../../identity/index.ts'
import { lastSales } from '../../tax/index.ts'
import { accountIn } from './account.ts'
import { billIfDue, booksOf, cancelCharge, recordPayment } from './billing.ts'
import { listCharges } from './charges.ts'
import { problems, servers } from './problems.ts'
import { sellerCompanies } from './sellers.ts'
import type { StaffCtx } from './staff-context.ts'
import * as subscriptions from './subscriptions.ts'
import { activeGrant, openSupportSession } from './support.ts'

const ok = { ok: true as const }

async function look(
  staff: StaffCtx,
  company: { id: string; createdAt: string; resellerName: string | null },
) {
  return staff.inCompany(company.id, async (ctx) => {
    const about = await getCompany(ctx)
    const branches = await listBranches(ctx)
    const subscription = await subscriptions.findSubscription(ctx)
    const account = await accountIn(ctx.tx, ctx.services, ctx.now, null)
    const venues = await servers(ctx)
    const sales = await lastSales(ctx)
    const signIn = await ctx.tx
      .selectFrom('platform.session')
      .select((eb) => eb.fn.max('createdAt').as('at'))
      .where('companyId', '=', company.id)
      .where('kind', '=', 'user')
      .executeTakeFirst()
    const owed = await ctx.tx
      .selectFrom('operator.charge')
      .select((eb) => eb.fn.sum<string | null>('totalFils').as('total'))
      .where('paidOn', 'is', null)
      .where('cancelledAt', 'is', null)
      .executeTakeFirst()
    const names = new Map(branches.map((b) => [b.id, b.name]))
    const closure = await ctx.tx
      .selectFrom('operator.closure')
      .select(['closeOn', 'closedAt'])
      .executeTakeFirst()
    const closedOn = closure?.closedAt ? localDate(new Date(closure.closedAt)) : null
    const summary: CustomerSummary = {
      id: company.id,
      name: about.name,
      createdAt: company.createdAt,
      resellerName: company.resellerName,
      status: (subscription?.status ?? 'none') as CustomerSummary['status'],
      plan: (subscription?.plan ?? null) as CustomerSummary['plan'],
      level: account?.level ?? 'full',
      reason: account?.reason ?? 'ok',
      branches: branches.filter((b) => b.status !== 'closed').length,
      lastActiveAt:
        [signIn?.at ?? null, ...sales.map((s) => s.at)]
          .filter((at): at is string => at !== null)
          .sort()
          .at(-1) ?? null,
      owedFils: Number(owed?.total ?? 0),
      closingOn: closedOn ? null : (closure?.closeOn ?? null),
      closedOn,
      // A closed account needs nobody: its server is gone and nothing will be paid or chosen.
      problems: closedOn
        ? []
        : [
            ...(closure ? [{ code: 'leaving' as const, branchName: null }] : []),
            ...(await problems(ctx, venues, names, account)),
          ],
    }
    return { summary, about, branches, venues, sales }
  })
}

/** Companies of customers. A seller's own business is not one of them, and a reseller sees only its own. */
async function companies(staff: StaffCtx, id?: string) {
  const sellers = await sellerCompanies(staff.tx)
  let query = staff.tx
    .selectFrom('identity.company as c')
    .leftJoin('operator.customerOf as o', 'o.companyId', 'c.id')
    .leftJoin('operator.reseller as r', 'r.id', 'o.resellerId')
    .select(['c.id', 'c.createdAt', 'r.name as resellerName'])
    .orderBy('c.createdAt')
  if (sellers.length > 0) query = query.where('c.id', 'not in', sellers)
  if (staff.staff.resellerId) query = query.where('o.resellerId', '=', staff.staff.resellerId)
  if (id) query = query.where('c.id', '=', id)
  return query.execute()
}

export async function listCustomers(staff: StaffCtx): Promise<CustomerSummary[]> {
  staff.require('customers_view')
  const found: CustomerSummary[] = []
  for (const company of await companies(staff)) found.push((await look(staff, company)).summary)
  // Those that need somebody come first, then by name.
  const weight = (c: CustomerSummary) => c.problems.length
  return found.sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name))
}

export async function restoreDrills(staff: StaffCtx): Promise<RestoreDrills> {
  staff.require('customers_view')
  const source = drills()
  const venues: RestoreDrills['venues'] = []
  for (const company of await companies(staff)) {
    const of = await staff.inCompany(company.id, async (ctx) => {
      const found = (await source?.venues(ctx)) ?? []
      if (found.length === 0) return []
      const { name } = await ctx.tx.selectFrom('identity.company').select('name').executeTakeFirstOrThrow()
      return found.map((venue) => ({ companyName: name, ...venue }))
    })
    venues.push(...of)
  }
  return {
    // A reseller sees its own customers, not the machine everybody is on.
    cloud: staff.staff.resellerId ? null : ((await source?.own(staff.services)) ?? null),
    // Those that need somebody come first: failing, then the longest without a good one.
    venues: venues.sort(
      (a, b) =>
        Number(b.failing) - Number(a.failing) || (a.lastGoodAt ?? '').localeCompare(b.lastGoodAt ?? ''),
    ),
  }
}

export async function customer(staff: StaffCtx, id: string): Promise<CustomerDetail> {
  staff.require('customers_view')
  const [company] = await companies(staff, id)
  if (!company) throw notFound('Customer')
  const { summary, about, branches, venues, sales } = await look(staff, company)
  const more = await staff.inCompany(id, async (ctx) => ({
    owner: await ownerOf(ctx),
    subscription: await subscriptions.viewSubscription(ctx),
  }))
  const grant = await staff.inCompany(id, (ctx) => activeGrant(ctx))
  const history = await staff.tx
    .selectFrom('operator.log')
    .select(['at', 'staffName', 'action'])
    .where('aboutCompanyId', '=', id)
    .orderBy('at', 'desc')
    .limit(50)
    .execute()
  return {
    ...summary,
    legalName: about.legalName,
    trn: about.trn,
    ownerName: more.owner?.name ?? null,
    ownerEmail: more.owner?.email ?? null,
    ownerPhone: more.owner?.phone ?? null,
    venues: branches.map((b) => {
      const server = venues.find((v) => v.branchId === b.id)
      return {
        id: b.id,
        name: b.name,
        emirate: b.emirate,
        status: b.status,
        lastSaleAt: sales.find((s) => s.branchId === b.id)?.at ?? null,
        server: server
          ? {
              name: server.name,
              version: server.version,
              state: server.state,
              lastSeenAt: server.lastSeenAt,
              waitingChanges: server.waitingChanges,
              lastError: server.lastError,
              lastBackupAt: server.lastBackupAt,
              lastBackupOk: server.lastBackupOk,
            }
          : null,
      }
    }),
    subscription: more.subscription,
    charges: more.subscription.charges,
    supportUntil: grant?.expiresAt ?? null,
    supportReason: grant?.reason ?? null,
    history,
  }
}

/** Signs a customer up on their behalf. The owner signs in with the password given here and should change it. */
export async function createCustomer(
  services: Services,
  input: NewCustomer,
  /** services.side when the caller already holds a connection. */
  pool: Database = services.db,
): Promise<{ id: string; branchId: string }> {
  const { companyId, branchId } = await createCompany(
    services,
    {
      companyName: input.companyName,
      ownerName: input.ownerName,
      email: input.email,
      password: input.password,
      language: input.language,
      branch: {
        name: input.branchName,
        emirate: input.emirate,
        zone: 'mainland',
        venueTypes: [input.venueType],
        insideHotel: false,
        alcoholLicensed: false,
        shishaLicensed: false,
        closingHour: 5,
        status: 'active',
      },
    },
    pool,
  )
  return { id: companyId, branchId }
}

/** Runs one change of a customer's subscription and notes who did it. */
async function change(
  staff: StaffCtx,
  id: string,
  action: string,
  details: Record<string, unknown>,
  work: Parameters<StaffCtx['inCompany']>[1],
) {
  staff.require('subscriptions')
  const [company] = await companies(staff, id)
  if (!company) throw notFound('Customer')
  await staff.inCompany(id, work)
  await staff.log(action, { companyId: id, details })
  return ok
}

export const setPlan = (staff: StaffCtx, id: string, input: ChoosePlanInput) =>
  change(staff, id, 'plan_set', { ...input }, (ctx) => subscriptions.choosePlan(ctx, input))
export const setTrial = (staff: StaffCtx, id: string, endsOn: string) =>
  change(staff, id, 'trial_set', { endsOn }, (ctx) => subscriptions.setTrial(ctx, endsOn))
export const suspend = (staff: StaffCtx, id: string, input: { from: string; reason: string }) =>
  change(staff, id, 'suspension_announced', { ...input }, (ctx) => subscriptions.suspend(ctx, input))
export const unsuspend = (staff: StaffCtx, id: string) =>
  change(staff, id, 'suspension_lifted', {}, (ctx) => subscriptions.unsuspend(ctx))

export async function listPlans(staff: StaffCtx): Promise<PlanPrice[]> {
  staff.require('customers_view')
  return subscriptions.priceList(staff.tx, staff.staff.resellerId)
}

export async function savePlanPrice(
  staff: StaffCtx,
  code: string,
  input: { monthlyFils: number; yearlyFils: number },
) {
  staff.require('plans')
  const known = await staff.tx
    .selectFrom('operator.plan')
    .select('code')
    .where('code', '=', code)
    .executeTakeFirst()
  if (!known) throw conflict('unknown_plan', 'This plan does not exist')
  const { resellerId } = staff.staff
  if (resellerId) {
    await staff.tx
      .insertInto('operator.resellerPrice')
      .values({ resellerId, code, ...input })
      .onConflict((c) => c.columns(['resellerId', 'code']).doUpdateSet(input))
      .execute()
  } else {
    await staff.tx.updateTable('operator.plan').set(input).where('code', '=', code).execute()
  }
  await staff.log('price_changed', { details: { code, ...input } })
  return ok
}

export async function billCustomer(staff: StaffCtx, id: string) {
  staff.require('billing')
  const [company] = await companies(staff, id)
  if (!company) throw notFound('Customer')
  const invoiceNumber = await staff.inCompany(id, async (ctx) => {
    if (!(await booksOf(ctx))) throw conflict('no_seller', 'Set up your own business first')
    return billIfDue(ctx)
  })
  if (invoiceNumber) await staff.log('invoiced', { companyId: id, details: { invoiceNumber } })
  return { invoiceNumber }
}

export async function openCharges(staff: StaffCtx): Promise<OpenCharge[]> {
  staff.require('billing')
  const rows = await staff.tx
    .selectFrom('operator.charge as ch')
    .innerJoin('identity.company as c', 'c.id', 'ch.companyId')
    .select(['ch.companyId', 'c.name'])
    .where('ch.paidOn', 'is', null)
    .where('ch.cancelledAt', 'is', null)
    .orderBy('ch.dueOn')
    .execute()
  const own = new Set((await companies(staff)).map((c) => c.id))
  const found: OpenCharge[] = []
  for (const companyId of new Set(rows.map((r) => r.companyId).filter((id) => own.has(id)))) {
    const charges = await staff.inCompany(companyId, listCharges)
    const name = rows.find((r) => r.companyId === companyId)?.name ?? ''
    found.push(
      ...charges
        .filter((c) => !c.paidOn && !c.cancelled)
        .map((c) => ({ ...c, customerId: companyId, customerName: name })),
    )
  }
  return found.sort((a, b) => a.dueOn.localeCompare(b.dueOn))
}

export async function pay(staff: StaffCtx, chargeId: string, input: PaymentInput) {
  staff.require('billing')
  const [company] = await companies(staff, input.customerId)
  if (!company) throw notFound('Customer')
  await staff.inCompany(input.customerId, (ctx) => recordPayment(ctx, chargeId, input))
  await staff.log('payment_recorded', { companyId: input.customerId, details: { chargeId, ...input } })
  return ok
}

export async function cancel(
  staff: StaffCtx,
  chargeId: string,
  input: { customerId: string; reason: string },
) {
  staff.require('billing')
  const [company] = await companies(staff, input.customerId)
  if (!company) throw notFound('Customer')
  await staff.inCompany(input.customerId, (ctx) => cancelCharge(ctx, chargeId, input.reason))
  await staff.log('invoice_cancelled', {
    companyId: input.customerId,
    details: { chargeId, reason: input.reason },
  })
  return ok
}

export async function enterAccount(staff: StaffCtx, id: string) {
  staff.require('support')
  const [company] = await companies(staff, id)
  if (!company) throw notFound('Customer')
  const session = await staff.inCompany(id, (ctx) => openSupportSession(ctx, staff.staff))
  await staff.log('looked_into_account', { companyId: id })
  return session
}

export async function mustBeCustomer(staff: StaffCtx, companyId: string): Promise<void> {
  const [company] = await companies(staff, companyId)
  if (!company) throw notFound('Customer')
}

/** A customer signed up by a reseller is the reseller's. */
export async function takeOn(staff: StaffCtx, companyId: string): Promise<void> {
  const { resellerId } = staff.staff
  if (!resellerId) return
  await staff.inCompany(companyId, (ctx) =>
    ctx.tx.insertInto('operator.customerOf').values({ id: ctx.newId(), companyId, resellerId }).execute(),
  )
}
