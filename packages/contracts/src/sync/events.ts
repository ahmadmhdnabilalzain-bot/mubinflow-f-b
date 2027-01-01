import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "sync.". */
export const syncEvents = {
  /**
   * Rows arrived from the other server. Events themselves do not travel, so a module that keeps worked-out figures
   * listens to this to work them out again. One event per table, only for tables somebody listens to.
   */
  'sync.rows_arrived': z.object({ table: z.string(), ids: z.array(Id) }),
} satisfies EventDefs
