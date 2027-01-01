import { z } from 'zod'
import { Id } from '../shared/fields.ts'
import { Allergen, FoodTag } from '../shared/food.ts'

/** Public contract of the guests module: endpoints, schemas and types. */

/** What the people serving and cooking need to know about a guest. Sent along with every order. */
export const OrderGuest = z.object({
  id: Id,
  name: z.string(),
  /** Short number the guest can say at the till. */
  regularNumber: z.string().nullable(),
  vip: z.boolean(),
  visits: z.int(),
  /** Safety warnings. An order that contains one is stopped until a person confirms. */
  allergies: z.array(z.object({ allergen: Allergen, note: z.string().nullable() })),
  /** Wishes, applied to the order by themselves where the dish has a matching "leave out" option. */
  avoids: z.array(FoodTag),
  note: z.string().nullable(),
  /** Not to be served, with the reason. Shown to managers only. */
  blocked: z.boolean(),
})
export type OrderGuest = z.infer<typeof OrderGuest>
