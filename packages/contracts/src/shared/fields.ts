import { z } from 'zod'

/** Building blocks used by every module's contracts. */
/** In one spelling. A counter or a lock named after an id must not be dodged by writing it in capitals. */
export const Id = z.uuid().toLowerCase()
export const IdParams = z.object({ id: Id })
export const Fils = z.int()
export const PositiveFils = z.int().min(0)
export const QtyMilli = z.int()
export const BasisPoints = z.int().min(0).max(10_000)
// Between years that can be: arithmetic on a date past 9999 stops moving, and a loop over days then never ends.
export const IsoDate = z.iso.date().refine((d) => d >= '1900' && d < '2200', 'date_out_of_range')
export const IsoDateTime = z.iso.datetime({ offset: true })
export const Name = z.string().trim().min(1).max(120)
export const OptionalText = z.string().trim().max(500).nullish()

/**
 * A thing is named in at least one language, and the other is never forced. `name` is never stored empty: with an
 * Arabic name only it holds the Arabic, so every screen, paper and export has something to show.
 */
export const NameInEitherLanguage = z.string().trim().max(120).default('')
export function inEitherLanguage<S extends z.ZodType<{ name: string; nameAr?: string | null | undefined }>>(
  schema: S,
): S {
  return schema
    .overwrite((v) => (v.name ? v : { ...v, name: v.nameAr?.trim().slice(0, 120) ?? '' }))
    .refine((v) => v.name !== '', { path: ['name'], message: 'name_needed' })
}
/** What the English box of a form shows: empty while only the Arabic name is known, so it is asked again. */
export const englishName = (named: { name: string; nameAr?: string | null | undefined }): string =>
  named.name === named.nameAr ? '' : named.name
export const Language = z.enum(['en', 'ar'])
export const Ok = z.object({ ok: z.literal(true) })

/** The restaurant's logo and colour, for the pages guests see. Pages keep the text readable whatever the colour. */
export const GuestBrand = z.object({ logoFileId: Id.nullable(), color: z.string().nullable() })
export type GuestBrand = z.infer<typeof GuestBrand>

/** Uploads and lists. */
/** Who did it when the system did it by itself. Screens show it in the reader's language. */
export const SYSTEM_NAME = 'System'

export const Page = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
})
export const paged = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() })

/**
 * For a list that is shown whole as long as it is short: how many to give, and the answer says how many there are, so
 * that nothing is left out without being said.
 */
export const Shown = z.object({ limit: z.coerce.number().int().min(1).max(100_000).default(500) })
export const counted = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), total: z.int() })

export const EMIRATES = ['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'] as const
export const Emirate = z.enum(EMIRATES)
export type Emirate = z.infer<typeof Emirate>

export const VENUE_TYPES = [
  'restaurant',
  'cafe',
  'bakery',
  'bar',
  'lounge',
  'nightclub',
  'shisha',
  'cloud_kitchen',
  'food_truck',
  'catering',
  'hotel_outlet',
  'beach_club',
  'canteen',
  // A store room of its own, which the outlets draw from. It sells nothing.
  'store',
] as const
export const VenueType = z.enum(VENUE_TYPES)
export type VenueType = z.infer<typeof VenueType>

/** How an order reaches the kitchen. */
export const CHANNELS = [
  'waiter',
  'counter',
  'table_qr',
  'takeaway',
  'own_delivery',
  'phone',
  'web',
  'kiosk',
  'aggregator',
] as const
export const Channel = z.enum(CHANNELS)
export type Channel = z.infer<typeof Channel>
