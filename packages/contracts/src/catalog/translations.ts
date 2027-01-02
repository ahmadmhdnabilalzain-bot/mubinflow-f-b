import { z } from 'zod'
import { Id } from '../shared/fields.ts'

/** The languages a menu can be shown in besides English and Arabic, with the name each calls itself. */
export const MENU_LANGUAGES = {
  ru: 'Русский',
  hi: 'हिन्दी',
  ur: 'اردو',
  tl: 'Tagalog',
  zh: '中文',
} as const
export const MenuLanguage = z.enum(['ru', 'hi', 'ur', 'tl', 'zh'])
export type MenuLanguage = z.infer<typeof MenuLanguage>

export const MenuTextKind = z.enum(['item', 'section', 'group', 'option'])
export type MenuTextKind = z.infer<typeof MenuTextKind>

const Key = z.object({ kind: MenuTextKind, id: Id })

export const TranslationRow = Key.extend({
  /** The English text, and the Arabic name for whoever reads that better. */
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  text: z.object({ name: z.string(), description: z.string().nullable() }).nullable(),
  /** stale: the English changed since it was written, so guests see English until somebody looks again. */
  status: z.enum(['missing', 'draft', 'approved', 'stale']),
  origin: z.enum(['typed', 'imported', 'machine']).nullable(),
})
export type TranslationRow = z.infer<typeof TranslationRow>

export const TranslationSettings = z.object({
  /** Shown to guests to choose from. */
  languages: z.array(MenuLanguage).max(5),
})
export type TranslationSettings = z.infer<typeof TranslationSettings>

export const TranslationInput = Key.extend({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1_000).nullable().default(null),
})
export type TranslationInput = z.input<typeof TranslationInput>
