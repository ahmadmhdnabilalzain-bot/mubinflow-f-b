/** Short notes between staff, each readable in the reader's own language. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'
import { Job } from './jobs.ts'

export const NOTE_LANGUAGES = ['en', 'ar', 'hi', 'ur', 'bn', 'tl', 'ml', 'ne', 'ta'] as const
export const NoteLanguage = z.enum(NOTE_LANGUAGES)
export type NoteLanguage = z.infer<typeof NoteLanguage>

export const StaffNote = z.object({
  id: Id,
  fromName: z.string(),
  mine: z.boolean(),
  /** Empty: for everyone. */
  toJob: Job.nullable(),
  /** For the people on a shift that day. */
  toDay: IsoDate.nullable(),
  /** An answer to one person: who it is to. */
  toName: z.string().nullable(),
  /** Who wrote it, to answer them. Empty for a message from the system. */
  fromUserId: Id.nullable(),
  lang: NoteLanguage,
  body: z.string(),
  at: IsoDateTime,
  /** In the language asked for, when it has been translated. Made by a machine. */
  translation: z.string().nullable(),
  translating: z.boolean(),
  problem: z.string().nullable(),
})
export type StaffNote = z.infer<typeof StaffNote>

export const notesApi = {
  notes: endpoint({
    method: 'GET',
    path: '/people/me/notes',
    summary: 'Notes for me, with translations into one language',
    access: 'people.self',
    scope: 'branch',
    query: z.object({ lang: NoteLanguage }),
    response: z.array(StaffNote),
  }),
  writeNote: endpoint({
    method: 'POST',
    path: '/people/me/notes',
    summary: 'Write a note to the team',
    access: 'people.self',
    scope: 'branch',
    body: z.object({
      id: Id,
      body: z.string().trim().min(1).max(500),
      lang: NoteLanguage,
      toJob: Job.nullable(),
      toDay: IsoDate.nullish(),
      toUserId: Id.nullish(),
    }),
    response: Ok,
  }),
  translateNote: endpoint({
    method: 'POST',
    path: '/people/me/notes/:id/translate',
    summary: 'Have a note translated into my language',
    access: 'people.self',
    scope: 'branch',
    params: IdParams,
    body: z.object({ lang: NoteLanguage }),
    response: Ok,
  }),
}
