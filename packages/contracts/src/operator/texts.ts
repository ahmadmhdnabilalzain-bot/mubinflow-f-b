/** The seller's list of staff-screen texts that a native speaker has confirmed. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { IsoDateTime, Ok } from '../shared/fields.ts'

export const CHECKED_LANGUAGES = ['hi', 'ur', 'bn', 'tl', 'ml', 'ne', 'ta'] as const
export const CheckedLanguage = z.enum(CHECKED_LANGUAGES)
export type CheckedLanguage = z.infer<typeof CheckedLanguage>

const Item = z.object({
  key: z.string().min(1).max(200),
  text: z.string().min(1).max(4_000),
  english: z.string().min(1).max(4_000),
})

export const textsApi = {
  checkedTexts: endpoint({
    method: 'GET',
    path: '/operator/texts/:lang',
    summary: 'Which texts of one language a speaker has confirmed',
    access: 'operator',
    params: z.object({ lang: CheckedLanguage }),
    response: z.array(Item.extend({ checkedBy: z.string(), at: IsoDateTime })),
  }),
  confirmTexts: endpoint({
    method: 'PUT',
    path: '/operator/texts/:lang',
    summary: 'Record that a speaker has read these texts and found them right',
    access: 'operator',
    params: z.object({ lang: CheckedLanguage }),
    body: z.object({ checkedBy: z.string().trim().min(2).max(120), items: z.array(Item).min(1).max(200) }),
    response: Ok,
  }),
  unconfirmTexts: endpoint({
    method: 'POST',
    path: '/operator/texts/:lang/unconfirm',
    summary: 'Take a confirmation back',
    access: 'operator',
    params: z.object({ lang: CheckedLanguage }),
    body: z.object({ keys: z.array(z.string()).min(1).max(200) }),
    response: Ok,
  }),
}
