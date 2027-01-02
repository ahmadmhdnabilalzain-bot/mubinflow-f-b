import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "channels.". */
export const channelsEvents = {
  /** Something is waiting to be told to a delivery app. */
  'channels.reply_queued': z.object({ appId: Id }),
} satisfies EventDefs
