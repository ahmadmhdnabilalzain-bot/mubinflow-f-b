import { type AccountState, featuresOf, PLAN_FEATURES, type PlanFeature } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { type Tx, withCompany } from '../../../platform/db.ts'
import type { Services } from '../../../platform/services.ts'
import { isDemoCompany } from '../../identity/index.ts'
import { type AccountFacts, type Standing, standingOn } from '../domain/account.ts'
import { licensed } from './licence.ts'
import { sellerCompanies } from './sellers.ts'

/** The hour a company's day turns when no branch is in question. */
export const COMPANY_CLOSING_HOUR = 5

export interface Account extends Standing {
  features: PlanFeature[]
}

interface Known {
  facts: AccountFacts
  features: PlanFeature[]
}

async function known(tx: Tx): Promise<Known | null> {
  const subscription = await tx.selectFrom('operator.subscription').selectAll().executeTakeFirst()
  if (!subscription) return null
  // The seller does not sell to itself, whatever order its business was set up in.
  if ((await sellerCompanies(tx)).includes(subscription.companyId)) return null
  // A demo is nobody's customer: nothing is ever held back from it.
  if (await isDemoCompany(tx)) return null
  const closure = await tx.selectFrom('operator.closure').select('closeOn').executeTakeFirst()
  const unpaid = await tx
    .selectFrom('operator.charge')
    .select((eb) => eb.fn.min('dueOn').as('since'))
    .where('paidOn', 'is', null)
    .where('cancelledAt', 'is', null)
    .executeTakeFirst()
  return {
    facts: {
      status: subscription.status as AccountFacts['status'],
      trialEndsOn: subscription.trialEndsOn,
      unpaidSince: unpaid?.since ?? null,
      suspendFrom: subscription.suspendFrom,
      closingOn: closure?.closeOn ?? null,
      pausedFrom: subscription.pausedFrom,
      pausedUntil: subscription.pausedUntil,
    },
    // A trial shows everything the product can do.
    features:
      subscription.status === 'trial' || !subscription.plan
        ? [...PLAN_FEATURES]
        : featuresOf(subscription.plan as never, subscription.addons as never),
  }
}

/**
 * Where the company stands now. null when nobody charges it: then nothing is limited.
 * tx must be limited to the company.
 */
export async function accountIn(
  tx: Tx,
  services: Services,
  now: Date,
  closingHour: number | null,
): Promise<Account | null> {
  const hour = closingHour ?? COMPANY_CLOSING_HOUR
  // A venue's own server goes by the licence the cloud signed; the cloud by its own records.
  if (services.config.nodeKind === 'venue') return licensed(tx, services, now, hour)
  const found = await known(tx)
  if (!found) return null
  return { ...standingOn(found.facts, businessDay(now, hour)), features: found.features }
}

/** What a licence written now would say. */
export const licensable = known

export const accountOf = (services: Services, companyId: string, closingHour: number | null) =>
  withCompany(services.db, companyId, (tx) => accountIn(tx, services, services.clock.now(), closingHour))

export const asState = (
  account: Account | null,
  about: Pick<AccountState, 'notices' | 'support'>,
): AccountState => ({
  ...(account ?? { level: 'full', reason: 'ok', warnings: [], features: [...PLAN_FEATURES] }),
  ...about,
})
