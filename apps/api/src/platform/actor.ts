import { type Permission, permissionsOf, SYSTEM_NAME } from '@mubinflow/contracts'
import type { Tx } from './db.ts'

/** Who is making a request. */
export interface Actor {
  kind: 'user' | 'guest' | 'device' | 'operator' | 'system'
  id: string | null
  name: string
  sessionId: string | null
  deviceId: string | null
  /** The branch a paired device or a guest belongs to. */
  homeBranchId: string | null
  /** Permissions held in every branch. */
  everywhere: ReadonlySet<Permission>
  byBranch: ReadonlyMap<string, ReadonlySet<Permission>>
  /** Extra facts kept with the session, for example the table a guest sits at. */
  data: Record<string, unknown>
}

/**
 * What a PIN never gives, however high the person who typed it: moving money, pay, who may sign in, and taking the
 * company's data away. A PIN is four digits typed in front of guests. These need the email and password.
 */
export const PASSWORD_ONLY: ReadonlySet<Permission> = new Set<Permission>([
  'identity.manage_company',
  'identity.manage_users',
  'payments.manage',
  'payments.chargebacks',
  'operator.grant_support',
  'sync.manage',
  'guests.export',
  'ledger.manage',
  'ledger.pay_suppliers',
  'ledger.receivables',
  'ledger.partners',
  'people.view_pay',
  'people.manage_pay',
  'people.run_payroll',
  'people.approve_payroll',
  'tax.manage_settings',
  'tax.file_returns',
  'tax.manage_einvoicing',
  'insights.manage_alerts',
  'nightlife.reports',
  'setup.import',
  'integrations.manage',
])

/**
 * What a card or wristband gives: what the people on the floor hold. A card can be lent, dropped or copied, so a
 * manager who signs in with one still types their PIN for a manager's act.
 */
export const CARD_GIVES: ReadonlySet<Permission> = new Set(
  (['cashier', 'waiter', 'kitchen', 'host', 'driver'] as const).flatMap((role) => permissionsOf(role)),
)

/** Company setting: whoever holds an office right must sign in with two steps. */
export const TWO_STEP_SETTING = 'identity.two_step_required'

/** Whether somebody holds any right that a PIN would not give: these are the people who run the company. */
export const runsTheOffice = (held: Pick<Actor, 'everywhere' | 'byBranch'>): boolean =>
  [held.everywhere, ...held.byBranch.values()].some((set) => [...set].some((p) => PASSWORD_ONLY.has(p)))

const NONE: ReadonlySet<Permission> = new Set()

export const SYSTEM_ACTOR: Actor = {
  kind: 'system',
  id: null,
  name: SYSTEM_NAME,
  sessionId: null,
  deviceId: null,
  homeBranchId: null,
  everywhere: NONE,
  byBranch: new Map(),
  data: {},
}

/**
 * Somebody of the seller's support looking into a company's account, with its permission. They only ever read, and what
 * they read is written down for the company.
 */
export const isSupport = (actor: Actor): boolean =>
  actor.kind === 'operator' && typeof actor.data.support === 'string'

/** What support is never shown: health notes, pay, identity documents, and taking the data away. */
export const HIDDEN_FROM_SUPPORT: readonly Permission[] = [
  'guests.health',
  'guests.export',
  'people.view_pay',
  'people.manage_pay',
  'people.run_payroll',
  'people.approve_payroll',
  'people.manage_staff',
  'operator.manage_subscription',
  // The export of one guest carries their health notes, and the activity log names amounts of pay.
  'guests.privacy',
  'identity.view_audit',
]

/** Reads that hand out the codes guests order with, which would still work after support has left. */
export const CLOSED_TO_SUPPORT: readonly string[] = [
  // Allergies, and the names and birthdays of children.
  '/reservations/briefing',
  '/guests/:id/children',
  '/ordering/returns',
  '/floor/qr-cards',
  '/ordering/guest-desk',
  '/ordering/guest-settings',
  // A guest's private link to their booking.
  '/reservations/:id/link',
  // Incident reports tell who was ill and how.
  '/compliance/incidents',
  '/compliance/inspection',
  // Whole books in one file are taking the data away.
  '/ledger/export',
  '/tax/audit-file',
  '/devices/jobs/:id/picture',
]

/** Without a branch this asks "anywhere at all", which fits company-wide screens. */
export function can(actor: Actor, permission: Permission, branchId?: string | null): boolean {
  if (actor.kind === 'system') return true
  if (actor.everywhere.has(permission)) return true
  if (branchId) return actor.byBranch.get(branchId)?.has(permission) ?? false
  return [...actor.byBranch.values()].some((set) => set.has(permission))
}

/** Whether the person may see this branch at all. */
export function reachesBranch(actor: Actor, branchId: string): boolean {
  if (actor.kind === 'system' || actor.everywhere.size > 0 || actor.data.reachesAll === true) return true
  return actor.homeBranchId === branchId || actor.byBranch.has(branchId)
}

/** Held for all branches, or in each one there is: someone with every branch of a company has the whole of it. */
export async function heldEverywhere(tx: Tx, actor: Actor, permission: Permission): Promise<boolean> {
  if (actor.kind === 'system' || actor.everywhere.has(permission)) return true
  const branches = await tx
    .selectFrom('identity.branch')
    .select('id')
    .where('deletedAt', 'is', null)
    .execute()
  return branches.every((b) => actor.byBranch.get(b.id)?.has(permission))
}
