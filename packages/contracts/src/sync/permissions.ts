import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "sync.". */
export const syncPermissions = {
  'sync.manage': { en: "Connect a venue's own server", ar: 'ربط خادم الفرع', roles: [] },
} satisfies PermissionDefs
