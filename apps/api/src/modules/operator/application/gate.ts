import { featureOfApi } from '@mubinflow/contracts'
import { withCompany } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import type { EntitlementGate, NewOrderGate, Services } from '../../../platform/services.ts'
import { mayOpenOrders, refusalFor } from '../domain/account.ts'
import { accountOf } from './account.ts'

const SENTENCES = {
  not_in_plan: 'Your plan does not include this',
  account_limited: 'This waits until your account is in order. Selling is not affected.',
  selling_stopped: 'New orders are stopped for this account. Open orders can be finished and paid.',
} as const

/** The one place that decides what a company's account allows. Every request of a company passes here. */
export function entitlementGate(services: Services): EntitlementGate {
  return async ({ endpoint, companyId, closingHour }) => {
    const feature = featureOfApi(endpoint.path)
    // Nothing to look up for what no account could ever refuse.
    if (!feature && !refusalFor('limited', endpoint)) return
    const account = await accountOf(services, companyId, closingHour)
    if (!account) return
    if (feature && !account.features.includes(feature)) {
      throw new AppError(403, 'not_in_plan', SENTENCES.not_in_plan, { feature })
    }
    const refusal = refusalFor(account.level, endpoint)
    if (refusal) throw new AppError(403, refusal, SENTENCES[refusal])
  }
}

/** New orders stop on a stopped or paused account, and in a branch that was closed. */
export function newOrderGate(services: Services): NewOrderGate {
  return async ({ companyId, branchId, closingHour }) => {
    const account = await accountOf(services, companyId, closingHour)
    if (!account) return
    const branch = await withCompany(services.db, companyId, (tx) =>
      tx.selectFrom('identity.branch').select('status').where('id', '=', branchId).executeTakeFirst(),
    )
    if (!mayOpenOrders(account.level) || branch?.status === 'closed') {
      throw new AppError(403, 'selling_stopped', SENTENCES.selling_stopped)
    }
  }
}
