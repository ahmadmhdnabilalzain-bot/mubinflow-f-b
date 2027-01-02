import { partnerOnly } from '../partner-only.ts'

export default partnerOnly(
  'noon',
  { en: 'noon Food', ar: 'نون فود' },
  {
    en: 'noon Food publishes no interface for tills. Ask your account manager. Until then type the orders in.',
    ar: 'لا تنشر نون فود واجهة لأنظمة البيع. اسألوا مدير حسابكم. وحتى ذلك الحين أدخلوا الطلبات يدوياً.',
  },
  ['No public till interface found, 2027-01-02'],
)
