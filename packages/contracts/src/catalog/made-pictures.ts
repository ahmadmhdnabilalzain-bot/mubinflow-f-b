import { z } from 'zod'
import { Id } from '../shared/fields.ts'

/** A dish that has no photo of its own, and so may be given a picture made by a computer. */
export const MadePicture = z.object({
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** What guests see today. */
  shows: z.enum(['nothing', 'drawing', 'made']),
  fileId: Id.nullable(),
  /** Waiting to be approved. Only people who look after the menu can open it. */
  draftFileId: Id.nullable(),
})
export type MadePicture = z.infer<typeof MadePicture>

export const MadePictures = z.object({
  enabled: z.boolean(),
  /** Whether a service that makes pictures is connected. */
  canMake: z.boolean(),
  items: z.array(MadePicture),
})
export type MadePictures = z.infer<typeof MadePictures>
