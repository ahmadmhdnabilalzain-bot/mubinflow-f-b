import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDateTime, Ok } from '../shared/fields.ts'
import { Job, Person } from './jobs.ts'

/** Messages to the team, in the languages the team reads, with who has read them. */

/** The languages staff in UAE venues commonly read. The screens themselves are in English and Arabic. */
export const ANNOUNCEMENT_LANGUAGES = ['en', 'ar', 'hi', 'ur', 'tl', 'ml', 'bn', 'ne', 'ta'] as const
export const AnnouncementLanguage = z.enum(ANNOUNCEMENT_LANGUAGES)
export type AnnouncementLanguage = z.infer<typeof AnnouncementLanguage>

export const AnnouncementText = z.object({
  lang: AnnouncementLanguage,
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
})
export type AnnouncementText = z.infer<typeof AnnouncementText>

export const AnnouncementInput = z.object({
  texts: z
    .array(AnnouncementText)
    .min(1)
    .max(ANNOUNCEMENT_LANGUAGES.length)
    .refine((texts) => new Set(texts.map((t) => t.lang)).size === texts.length, 'language_twice'),
  /** Empty: every branch. */
  branchId: Id.nullable().default(null),
  /** Empty: every job. */
  job: Job.nullable().default(null),
})
export type AnnouncementInput = z.infer<typeof AnnouncementInput>

export const Announcement = z.object({
  id: Id,
  texts: z.array(AnnouncementText),
  branchId: Id.nullable(),
  job: Job.nullable(),
  by: z.string(),
  at: IsoDateTime,
  withdrawn: z.boolean(),
  read: z.int(),
  /** How many people it is meant for, as the team stands now. */
  audience: z.int(),
})
export type Announcement = z.infer<typeof Announcement>

export const AnnouncementReaders = z.object({
  read: z.array(Person.extend({ at: IsoDateTime })),
  unread: z.array(Person),
})
export type AnnouncementReaders = z.infer<typeof AnnouncementReaders>

export const MyAnnouncement = z.object({
  id: Id,
  texts: z.array(AnnouncementText),
  by: z.string(),
  at: IsoDateTime,
  readAt: IsoDateTime.nullable(),
})
export type MyAnnouncement = z.infer<typeof MyAnnouncement>

export const announcementsApi = {
  listAnnouncements: endpoint({
    method: 'GET',
    path: '/people/announcements',
    summary: 'Messages to the team and how many have read them',
    access: 'people.announce',
    response: z.array(Announcement),
  }),
  announcementReaders: endpoint({
    method: 'GET',
    path: '/people/announcements/:id/readers',
    summary: 'Who has read a message and who has not',
    access: 'people.announce',
    params: IdParams,
    response: AnnouncementReaders,
  }),
  publishAnnouncement: endpoint({
    method: 'PUT',
    path: '/people/announcements/:id',
    summary: 'Send a message to the team',
    access: 'people.announce',
    params: IdParams,
    body: AnnouncementInput,
    response: Ok,
  }),
  withdrawAnnouncement: endpoint({
    method: 'POST',
    path: '/people/announcements/:id/withdraw',
    summary: 'Take a message back',
    access: 'people.announce',
    params: IdParams,
    response: Ok,
  }),
  myAnnouncements: endpoint({
    method: 'GET',
    path: '/people/me/announcements',
    summary: 'Messages for me',
    access: 'people.self',
    response: z.array(MyAnnouncement),
  }),
  readAnnouncement: endpoint({
    method: 'POST',
    path: '/people/me/announcements/:id/read',
    summary: 'Say I have read a message',
    access: 'people.self',
    params: IdParams,
    response: Ok,
  }),
}
