import { orderingApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'

/** What is often bought with this dish in this branch. Worked out once a day, so read once a screen. */
export function useLearned(itemId: string | undefined): readonly string[] {
  const learned = useApi(orderingApi.boughtTogether)
  return itemId ? (learned.data?.items[itemId] ?? []) : []
}
