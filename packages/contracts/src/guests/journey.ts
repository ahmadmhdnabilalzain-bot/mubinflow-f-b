import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, Ok } from '../shared/fields.ts'

/** From a first visit to a third: the three weeks that decide whether somebody becomes a regular. */

const Words = z.string().trim().max(400)
export const JourneyStep = z.object({
  /** So many days after the visit, if they have not come again by then. */
  afterDays: z.int().min(1).max(14),
  messageEn: Words,
  messageAr: Words,
})
export type JourneyStep = z.infer<typeof JourneyStep>

export const JourneySettings = z.object({
  /** Messages go by themselves only while this is on, and only to guests who agreed to offers. */
  send: z.boolean(),
  channel: z.enum(['whatsapp', 'sms']),
  /** After the first visit. */
  first: JourneyStep,
  /** After the second. */
  second: JourneyStep,
})
export type JourneySettings = z.infer<typeof JourneySettings>

export const JourneyGuest = z.object({
  guestId: Id,
  name: z.string(),
  regularNumber: z.string(),
  firstVisit: IsoDate,
  lastVisit: IsoDate,
  visits: z.int(),
  daysLeft: z.int(),
  /** They agreed to offers by message. */
  mayMessage: z.boolean(),
  /** The step already written to them. */
  written: z.enum(['first', 'second']).nullable(),
})
export type JourneyGuest = z.infer<typeof JourneyGuest>

export const JourneyOverview = z.object({
  /** New guests whose three weeks ended in the last twelve weeks. */
  decided: z.int(),
  cameTwice: z.int(),
  madeIt: z.int(),
  onTheWay: z.array(JourneyGuest),
})
export type JourneyOverview = z.infer<typeof JourneyOverview>

export const journeyApi = {
  overview: endpoint({
    method: 'GET',
    path: '/guests/journey',
    summary: 'New guests in their first three weeks, and how many of the earlier ones stayed',
    access: 'guests.view',
    response: JourneyOverview,
  }),
  settings: endpoint({
    method: 'GET',
    path: '/guests/journey/settings',
    summary: 'The messages that follow a first and a second visit',
    access: 'guests.marketing',
    only: 'cloud',
    response: JourneySettings,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/guests/journey/settings',
    summary: 'Change the messages that follow a first and a second visit',
    access: 'guests.marketing',
    wholeCompany: true,
    only: 'cloud',
    body: JourneySettings,
    response: Ok,
  }),
}
