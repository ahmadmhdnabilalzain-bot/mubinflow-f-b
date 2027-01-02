import { partnerOnly } from '../partner-only.ts'

export default partnerOnly(
  'smiles',
  { en: 'Smiles', ar: 'Smiles' },
  {
    en: 'Smiles publishes no interface for tills. Ask your account manager. Until then type the orders in.',
    ar: 'لا تنشر Smiles واجهة لأنظمة البيع. اسألوا مدير حسابكم. وحتى ذلك الحين أدخلوا الطلبات يدوياً.',
  },
  ['No public till interface found, 2027-01-02'],
)
