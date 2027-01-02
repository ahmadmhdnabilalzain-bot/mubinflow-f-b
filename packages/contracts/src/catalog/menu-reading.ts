/** A menu read from a photo or PDF. Nothing of it is on the menu until a person has ticked each dish. */
import { z } from 'zod'
import { Id, PositiveFils } from '../shared/fields.ts'

const Name = z.string().trim().min(1).max(120)
const OptionalName = z.string().trim().max(120)
const Price = PositiveFils.max(100_000_000)

/** Why a dish needs a closer look. */
export const READING_DOUBTS = [
  'unsure',
  'no_price',
  'zero_price',
  'high_price',
  'odd_text',
  'twice',
  'on_menu',
] as const
export const ReadingDoubt = z.enum(READING_DOUBTS)
export type ReadingDoubt = z.infer<typeof ReadingDoubt>

/** A size with its full price, or an extra with what it adds. Null: the paper does not say. */
const ReadChoice = z.object({ name: Name, nameAr: OptionalName, priceFils: Price.nullable() })

export const ReadDish = z.object({
  section: OptionalName,
  sectionAr: OptionalName,
  name: Name,
  nameAr: OptionalName,
  description: z.string().trim().max(500),
  priceFils: Price.nullable(),
  sizes: z.array(ReadChoice).max(10),
  extras: z.array(ReadChoice).max(30),
})
export type ReadDish = z.infer<typeof ReadDish>

export const MenuReading = z.object({
  id: Id,
  status: z.enum(['waiting', 'working', 'done', 'failed']),
  problem: z.string().nullable(),
  /** Already taken into the menu. */
  used: z.boolean(),
  fileId: Id,
  dishes: z.array(ReadDish.extend({ doubts: z.array(ReadingDoubt) })),
})
export type MenuReading = z.infer<typeof MenuReading>

export const ApplyMenuReading = z.object({
  brandId: Id,
  menuId: Id.nullable(),
  dishes: z
    .array(
      ReadDish.extend({
        /** The person has compared this dish with the paper. */
        checked: z.literal(true),
      }),
    )
    .min(1)
    .max(300),
})
export type ApplyMenuReading = z.infer<typeof ApplyMenuReading>

export const MenuReadingResult = z.object({
  rows: z.array(
    z.object({ name: z.string(), action: z.enum(['create', 'skip']), code: z.string().nullable() }),
  ),
})
