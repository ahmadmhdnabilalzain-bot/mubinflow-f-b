import type { PermissionDefs } from '../shared/permission.ts'

export const aiPermissions = {
  'ai.manage': {
    en: 'Set up the language models and their monthly limit',
    ar: 'إعداد النماذج اللغوية وحدّها الشهري',
    roles: [],
  },
} satisfies PermissionDefs
