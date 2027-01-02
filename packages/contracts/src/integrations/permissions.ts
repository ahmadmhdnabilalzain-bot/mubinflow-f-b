import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "integrations.". */
export const integrationsPermissions = {
  'integrations.manage': {
    en: 'Give other software access: keys and webhooks',
    ar: 'منح البرامج الأخرى حق الوصول: المفاتيح والإشعارات الآلية',
    roles: [],
  },
} satisfies PermissionDefs
