import type { Emirate } from '@mubinflow/contracts'
import { type Dated, inForce } from './rule.ts'

/** What buying from a supplier whose licence has run out does. Research 02 §3 FS4. */
export interface SupplierLicenceRule extends Dated {
  /** true: ordering and receiving stop until somebody who may approve orders says why. */
  blocks: boolean
  emirate?: Emirate
}

export const SUPPLIER_LICENCE_RULES: readonly SupplierLicenceRule[] = [
  {
    emirate: 'DXB',
    blocks: true,
    validFrom: '2019-01-01',
    source: 'Dubai Municipality, FoodWatch: buy only from approved suppliers (research 02, §3 FS4)',
    confidence: 'official',
  },
  {
    // No such rule was found elsewhere: the venue is warned.
    blocks: false,
    validFrom: '2019-01-01',
    source: 'Good practice (research 02, §3 FS4)',
    confidence: 'unclear',
  },
]

export interface SupplierLicence {
  lapsed: boolean
  blocks: boolean
}

export function supplierLicence(expiresOn: string | null, emirate: Emirate, day: string): SupplierLicence {
  const rule =
    inForce(
      SUPPLIER_LICENCE_RULES.filter((r) => r.emirate === emirate),
      day,
    ) ??
    inForce(
      SUPPLIER_LICENCE_RULES.filter((r) => !r.emirate),
      day,
    )
  const lapsed = expiresOn !== null && expiresOn < day
  return { lapsed, blocks: lapsed && (rule?.blocks ?? false) }
}

export type SupplierApproval = 'approved' | 'pending' | 'suspended'

/**
 * Whether buying from a supplier in this state stops until somebody who may approve orders says why. One the venue
 * suspended stops everywhere: the owner said so. One not approved yet stops where a lapsed licence would.
 */
export function supplierApprovalBlocks(approval: SupplierApproval, emirate: Emirate, day: string): boolean {
  if (approval === 'approved') return false
  if (approval === 'suspended') return true
  return supplierLicence('0000-01-01', emirate, day).blocks
}
