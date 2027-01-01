import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "identity.". */
export const identityEvents = {
  'identity.company_created': z.object({ companyId: Id }),
  'identity.branch_created': z.object({ branchId: Id }),
} satisfies EventDefs
