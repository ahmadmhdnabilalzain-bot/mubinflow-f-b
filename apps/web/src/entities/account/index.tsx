import { type AccountState, type PlanFeature, subscriptionApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'

/** Where this company stands with the seller, and what its plan includes. */
export function useAccount(): AccountState | undefined {
  return useApi(subscriptionApi.accountState, { live: ['operator'] }).data
}

/**
 * Whether the plan includes something. Until the answer is there everything shows: the server refuses what is not
 * included, and a menu that fills in late is worse than one that is briefly too long.
 */
export function useHasFeature(): (feature: PlanFeature | null) => boolean {
  const account = useAccount()
  return (feature) => !feature || !account || account.features.includes(feature)
}
