import type { z } from 'zod'
import { catalogEvents } from './catalog/events.ts'
import { channelsEvents } from './channels/events.ts'
import { complianceEvents } from './compliance/events.ts'
import { devicesEvents } from './devices/events.ts'
import { floorEvents } from './floor/events.ts'
import { guestsEvents } from './guests/events.ts'
import { identityEvents } from './identity/events.ts'
import { inboxEvents } from './inbox/events.ts'
import { insightsEvents } from './insights/events.ts'
import { ledgerEvents } from './ledger/events.ts'
import { nightlifeEvents } from './nightlife/events.ts'
import { operatorEvents } from './operator/events.ts'
import { orderingEvents } from './ordering/events.ts'
import { paymentsEvents } from './payments/events.ts'
import { peopleEvents } from './people/events.ts'
import { purchasingEvents } from './purchasing/events.ts'
import { reservationsEvents } from './reservations/events.ts'
import { segmentsEvents } from './segments/events.ts'
import { setupEvents } from './setup/events.ts'
import { stockEvents } from './stock/events.ts'
import { syncEvents } from './sync/events.ts'
import { taxEvents } from './tax/events.ts'

export const EVENTS = {
  ...identityEvents,
  ...catalogEvents,
  ...floorEvents,
  ...orderingEvents,
  ...paymentsEvents,
  ...taxEvents,
  ...guestsEvents,
  ...reservationsEvents,
  ...inboxEvents,
  ...stockEvents,
  ...purchasingEvents,
  ...ledgerEvents,
  ...peopleEvents,
  ...complianceEvents,
  ...channelsEvents,
  ...nightlifeEvents,
  ...insightsEvents,
  ...operatorEvents,
  ...segmentsEvents,
  ...syncEvents,
  ...devicesEvents,
  ...setupEvents,
}
export type EventName = keyof typeof EVENTS & string
export type EventPayload<N extends EventName> = (typeof EVENTS)[N] extends z.ZodType
  ? z.output<(typeof EVENTS)[N]>
  : never
