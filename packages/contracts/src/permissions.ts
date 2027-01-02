import { aiPermissions } from './ai/permissions.ts'
import { catalogPermissions } from './catalog/permissions.ts'
import { channelsPermissions } from './channels/permissions.ts'
import { compliancePermissions } from './compliance/permissions.ts'
import { dealroomPermissions } from './dealroom/permissions.ts'
import { devicesPermissions } from './devices/permissions.ts'
import { floorPermissions } from './floor/permissions.ts'
import { guestsPermissions } from './guests/permissions.ts'
import { identityPermissions } from './identity/permissions.ts'
import { inboxPermissions } from './inbox/permissions.ts'
import { insightsPermissions } from './insights/permissions.ts'
import { integrationsPermissions } from './integrations/permissions.ts'
import { ledgerPermissions } from './ledger/permissions.ts'
import { nightlifePermissions } from './nightlife/permissions.ts'
import { operatorPermissions } from './operator/permissions.ts'
import { orderingPermissions } from './ordering/permissions.ts'
import { paymentsPermissions } from './payments/permissions.ts'
import { peoplePermissions } from './people/permissions.ts'
import { publicPagePermissions } from './publicpage/permissions.ts'
import { purchasingPermissions } from './purchasing/permissions.ts'
import { reservationsPermissions } from './reservations/permissions.ts'
import { segmentsPermissions } from './segments/permissions.ts'
import { setupPermissions } from './setup/permissions.ts'
import { BUILTIN_ROLES, type BuiltinRole, type PermissionDefs } from './shared/permission.ts'
import { stockPermissions } from './stock/permissions.ts'
import { syncPermissions } from './sync/permissions.ts'
import { taxPermissions } from './tax/permissions.ts'
import { upkeepPermissions } from './upkeep/permissions.ts'

export const PERMISSIONS = {
  ...identityPermissions,
  ...aiPermissions,
  ...catalogPermissions,
  ...floorPermissions,
  ...orderingPermissions,
  ...paymentsPermissions,
  ...taxPermissions,
  ...guestsPermissions,
  ...reservationsPermissions,
  ...inboxPermissions,
  ...stockPermissions,
  ...purchasingPermissions,
  ...ledgerPermissions,
  ...peoplePermissions,
  ...compliancePermissions,
  ...channelsPermissions,
  ...nightlifePermissions,
  ...insightsPermissions,
  ...operatorPermissions,
  ...segmentsPermissions,
  ...syncPermissions,
  ...devicesPermissions,
  ...setupPermissions,
  ...upkeepPermissions,
  ...integrationsPermissions,
  ...publicPagePermissions,
  ...dealroomPermissions,
} satisfies PermissionDefs
export type Permission = keyof typeof PERMISSIONS
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[]

export function permissionsOf(role: BuiltinRole): Permission[] {
  if (role === 'owner') return PERMISSION_KEYS
  const defs: PermissionDefs = PERMISSIONS
  return PERMISSION_KEYS.filter((key) => defs[key]?.roles.includes(role))
}
export { BUILTIN_ROLES, type BuiltinRole }
