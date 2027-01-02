import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

/** Marketing calls, and what the company must keep about the personal data it holds. */

const Words = z.string().trim().min(1, 'required').max(500)
const More = z.string().trim().max(2000).default('')

/** How long personal data is kept. Nothing is removed until the owner sets a period. */
export const PrivacySettings = z.object({
  /** Guest profiles with no visit, booking or word for this long are forgotten. */
  guestMonths: z.int().min(6).max(240).nullable().default(null),
  /** Names, numbers and notes of bookings older than this are removed. */
  bookingMonths: z.int().min(3).max(240).nullable().default(null),
  /** Who ordered, and where to, is removed from orders older than this. */
  orderMonths: z.int().min(3).max(240).nullable().default(null),
  /** What was written in chats and calls older than this is removed. */
  messageMonths: z.int().min(3).max(240).nullable().default(null),
  /** Phone, bank account and papers of people who left this long ago. The employee file is kept two years. */
  staffMonths: z.int().min(24).max(240).nullable().default(null),
  /** Whom to tell of a breach. The federal authority has not published an address to rely on. */
  breachContact: z.string().trim().max(200).default(''),
  /** The country the company requires its personal data to be kept in, as two letters. */
  dataRegion: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'two_letters')
    .default('AE'),
})
export type PrivacySettings = z.infer<typeof PrivacySettings>

export const ProcessingActivityInput = z.object({
  name: Words,
  purpose: Words,
  dataKept: Words,
  keptFor: Words,
  sharedWith: z.string().trim().max(500).default(''),
})
export type ProcessingActivityInput = z.input<typeof ProcessingActivityInput>
export const ProcessingActivity = ProcessingActivityInput.extend({ id: Id, sharedWith: z.string() })
export type ProcessingActivity = z.infer<typeof ProcessingActivity>

export const BreachInput = z.object({
  foundOn: IsoDate,
  what: Words,
  dataAffected: Words,
  peopleAffected: z.int().min(0).max(10_000_000).nullable().default(null),
  actions: More,
  authorityToldOn: IsoDate.nullable().default(null),
  peopleToldOn: IsoDate.nullable().default(null),
})
export type BreachInput = z.input<typeof BreachInput>
export const Breach = z.object({
  id: Id,
  foundOn: IsoDate,
  what: z.string(),
  dataAffected: z.string(),
  peopleAffected: z.int().nullable(),
  actions: z.string(),
  authorityToldOn: IsoDate.nullable(),
  peopleToldOn: IsoDate.nullable(),
})
export type Breach = z.infer<typeof Breach>

export const PrivacyRecords = z.object({
  settings: PrivacySettings,
  activities: z.array(ProcessingActivity),
  breaches: z.array(Breach.extend({ authorityDueOn: IsoDate.nullable() })),
  /** Where the server says it is. Null: whoever runs it has not said. */
  serverRegion: z.string().nullable(),
  /** Venues under a privacy law of their own. */
  regimes: z.array(
    z.object({
      branchId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      regime: z.enum(['difc', 'adgm']),
    }),
  ),
})
export type PrivacyRecords = z.infer<typeof PrivacyRecords>

export const GuestCallAttempt = z.object({
  id: Id,
  at: IsoDateTime,
  answered: z.boolean().nullable(),
  madeBy: z.string().nullable(),
})
export type GuestCallAttempt = z.infer<typeof GuestCallAttempt>

const records = { access: 'identity.manage_company', wholeCompany: true, only: 'cloud' } as const

export const privacyApi = {
  records: endpoint({
    method: 'GET',
    path: '/privacy',
    summary: 'Retention periods, the processing record and the breach log',
    ...records,
    response: PrivacyRecords,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/privacy/settings',
    summary: 'Set how long personal data is kept and whom to tell of a breach',
    ...records,
    body: PrivacySettings,
    response: Ok,
  }),
  saveActivity: endpoint({
    method: 'PUT',
    path: '/privacy/activities/:id',
    summary: 'Write a use of personal data into the processing record',
    ...records,
    params: IdParams,
    body: ProcessingActivityInput,
    response: Ok,
  }),
  removeActivity: endpoint({
    method: 'DELETE',
    path: '/privacy/activities/:id',
    summary: 'Take a use of personal data out of the processing record',
    ...records,
    params: IdParams,
    response: Ok,
  }),
  saveBreach: endpoint({
    method: 'PUT',
    path: '/privacy/breaches/:id',
    summary: 'Record a breach of personal data, or who has been told of it',
    ...records,
    params: IdParams,
    body: BreachInput,
    response: Ok,
  }),
  calls: endpoint({
    method: 'GET',
    path: '/guests/:id/calls',
    summary: 'Marketing calls made to a guest',
    access: 'guests.marketing',
    params: IdParams,
    response: z.array(GuestCallAttempt),
  }),
  startCall: endpoint({
    method: 'POST',
    path: '/guests/:id/calls',
    summary: 'Call a guest to sell something, if the law allows it now',
    access: 'guests.marketing',
    params: IdParams,
    response: z.object({ id: Id, phone: z.string() }),
  }),
  callOutcome: endpoint({
    method: 'POST',
    path: '/guests/calls/:id/outcome',
    summary: 'Say whether a marketing call was answered',
    access: 'guests.marketing',
    params: IdParams,
    body: z.object({ answered: z.boolean() }),
    response: Ok,
  }),
}
