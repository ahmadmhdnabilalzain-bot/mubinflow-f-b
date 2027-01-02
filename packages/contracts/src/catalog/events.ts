import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "catalog.". */
export const catalogEvents = {
  /** Something became sold out or available again in the event's branch. */
  'catalog.availability_changed': z.object({
    menuItemId: Id.nullable(),
    optionId: Id.nullable(),
    soldOut: z.boolean(),
  }),
  /** These items, or options they offer, are now said to contain something they were not said to before. */
  'catalog.allergens_changed': z.object({ itemIds: z.array(Id).min(1) }),
  /** Usual or standing prices changed. Empty when a price rule changed, which may cover any dish. */
  'catalog.prices_changed': z.object({ itemIds: z.array(Id) }),
  /** A branch changed how its menu follows the stock, so the figures are wanted again. */
  'catalog.stock_follow_changed': z.object({}),
  'catalog.menu_published': z.object({ menuIds: z.array(Id) }),
} satisfies EventDefs
