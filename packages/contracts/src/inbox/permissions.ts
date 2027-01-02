import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "inbox.". */
export const inboxPermissions = {
  'inbox.view': {
    en: 'Read calls and messages',
    ar: 'قراءة المكالمات والرسائل',
    roles: ['manager', 'host', 'cashier'],
  },
  'inbox.reply': {
    en: 'Answer calls and messages',
    ar: 'الرد على المكالمات والرسائل',
    roles: ['manager', 'host', 'cashier'],
  },
  'inbox.calls': {
    en: 'See who is calling when the phone rings',
    ar: 'رؤية المتصل عند رنين الهاتف',
    roles: ['manager', 'host', 'cashier'],
  },
  'inbox.settings': {
    en: 'Connect WhatsApp, SMS and the phone, and change message texts',
    ar: 'ربط واتساب والرسائل النصية والهاتف وتعديل نصوص الرسائل',
    roles: ['manager'],
  },
} satisfies PermissionDefs
