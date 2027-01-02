import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Channel, Id, IsoDate } from '../shared/fields.ts'

/** Events this module announces. Names start with "stock.". */
export const stockEvents = {
  /** Crossed its reorder level on the way down. Quantities in milli base units. */
  /** A branch started or stopped using a stand-in. added: what its dishes contain now, for those that changed. */
  'stock.substitutes_changed': z.object({
    added: z.array(z.object({ menuItemId: Id, allergens: z.array(z.string()) })),
  }),
  'stock.low': z.object({ ingredientId: Id, name: z.string(), onHandQty: z.int(), reorderQty: z.int() }),
  /** Nothing left. These menu items cannot be made. */
  'stock.depleted': z.object({ ingredientId: Id, menuItemIds: z.array(Id) }),
  'stock.replenished': z.object({ ingredientId: Id, menuItemIds: z.array(Id) }),
  /** What is on hand changed, for a branch whose menu follows the stock. Empty: look at everything. */
  'stock.levels_changed': z.object({ ingredientIds: z.array(Id) }),
  /** How many portions of these dishes and options can still be made in the event's branch. */
  'stock.portions_changed': z.object({
    dishes: z.array(
      z.object({
        kind: z.enum(['item', 'option']),
        id: Id,
        /** Null: stock does not limit it. */
        portions: z.int().nullable(),
        /** The same when packaging counts too. */
        portionsPacked: z.int().nullable(),
        /** What there is least of. */
        short: z
          .object({
            ingredientId: Id,
            name: z.string(),
            nameAr: z.string().nullable(),
            qty: z.int(),
            baseUnit: z.string(),
          })
          .nullable(),
        /** A figure was negative or never counted and was left out. */
        countNeeded: z.boolean(),
        /** The last delivery or count of what it is made of. */
        freshAt: z.string().nullable(),
      }),
    ),
  }),
  /** Two ingredients turned out to be one. Whatever refers to the first should now mean the second. */
  'stock.ingredients_joined': z.object({ fromId: Id, toId: Id }),
  /** What the sold lines cost, frozen at this moment. */
  'stock.sale_costed': z.object({
    orderId: Id,
    channel: Channel,
    businessDay: IsoDate,
    lines: z.array(
      z.object({
        lineId: Id,
        menuItemId: Id.nullable(),
        costFils: z.int(),
        /** True when an ingredient had no price yet, so the cost is too low. */
        incomplete: z.boolean(),
      }),
    ),
    costFils: z.int(),
  }),
  /** Stock value changed for another reason than a sale. Positive adds value. */
  'stock.value_changed': z.object({
    sourceId: Id,
    kind: z.enum([
      'waste',
      'count',
      'sale_reversed',
      'transfer_in',
      'transfer_out',
      'staff_meal',
      'production',
      'opening',
    ]),
    valueFils: z.int(),
    businessDay: IsoDate,
    /** For transfer_out: the branch the goods are sent to. */
    otherBranchId: Id.optional(),
    /** For transfer_in: what left with the goods and did not arrive. It comes off the way as a difference. */
    shortFils: z.int().optional(),
  }),
} satisfies EventDefs
