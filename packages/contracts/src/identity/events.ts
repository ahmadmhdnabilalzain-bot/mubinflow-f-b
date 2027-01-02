import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "identity.". */
export const identityEvents = {
  'identity.company_created': z.object({ companyId: Id }),
  'identity.branch_created': z.object({ branchId: Id }),
  /** Where it is, what it may serve, when it closes: anything about a branch was changed. */
  'identity.branch_updated': z.object({ branchId: Id }),
  /** A branch belongs to another of the companies from a day on. */
  'identity.branch_moved': z.object({ branchId: Id, entityId: Id }),
  /** An alert was written down: who hears of it outside the app is worked out from this. */
  'identity.notification_raised': z.object({ notificationId: Id }),
} satisfies EventDefs
