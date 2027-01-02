import { catalogApi } from '@mubinflow/contracts'

/** What shows a price, and so is asked for again after one changes. */
export const PRICE_REFRESHES = [
  catalogApi.listItems,
  catalogApi.getItem,
  catalogApi.priceHistory,
  catalogApi.plannedChanges,
  catalogApi.getMenu,
]
