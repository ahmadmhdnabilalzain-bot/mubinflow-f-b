import { z } from 'zod'
import { Id } from '../shared/fields.ts'

export const PictureStyle = z.enum(['daylight', 'evening', 'overhead'])

export const MadePictureSettings = z.object({
  enabled: z.boolean(),
  provider: z.enum(['fal', 'gemini']),
  style: PictureStyle,
  /** Proposals asked for each dish. */
  perDish: z.int().min(2).max(4),
  /** fal's model for improving a photo, which is not the one that makes pictures from words. */
  editModel: z.string().trim().max(100).nullable(),
})
export type MadePictureSettings = z.infer<typeof MadePictureSettings>

/** A dish and what can be done about its picture. */
export const MadePicture = z.object({
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** What guests see today: nothing, a made picture, or a photo of the venue's or the library's. */
  shows: z.enum(['nothing', 'made', 'own']),
  fileId: Id.nullable(),
  /** Proposals waiting to be approved. Only people who look after the menu can open them. */
  drafts: z.array(Id),
  making: z.boolean(),
  /** Why the last try gave nothing. */
  problem: z.string().nullable(),
})
export type MadePicture = z.infer<typeof MadePicture>

export const MadePictures = z.object({
  settings: MadePictureSettings,
  /** Why no picture could be made now. Null: ready. */
  problem: z.string().nullable(),
  canImprove: z.boolean(),
  /** Null while there is no price. */
  pricePerPictureFils: z.number().nullable(),
  usedFils: z.number(),
  limitFils: z.number(),
  items: z.array(MadePicture),
})
export type MadePictures = z.infer<typeof MadePictures>
