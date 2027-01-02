import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "channels.". */
export const channelsEvents = {
  /** Something is waiting to be told to a delivery app. */
  'channels.reply_queued': z.object({ appId: Id }),
  /** Food was out to a guest longer than the food safety rule allows. */
  'channels.delivery_overtime': z.object({
    deliveryId: Id,
    orderNumber: z.int(),
    minutes: z.int(),
    driverName: z.string(),
  }),
} satisfies EventDefs
