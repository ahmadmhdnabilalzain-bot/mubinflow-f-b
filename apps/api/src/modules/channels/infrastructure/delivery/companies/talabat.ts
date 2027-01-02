import { partnerOnly } from '../partner-only.ts'

export default partnerOnly(
  'talabat',
  { en: 'Talabat', ar: 'طلبات' },
  {
    en: 'Talabat gives its interface only to approved partners. Apply through your account manager. Until then type the orders in, or connect through a middleman that carries this app.',
    ar: 'لا تتيح طلبات واجهتها إلا للشركاء المعتمدين. قدّموا الطلب عبر مدير حسابكم. وحتى ذلك الحين أدخلوا الطلبات يدوياً، أو اربطوا عبر وسيط يشمل هذا التطبيق.',
  },
  [
    'Delivery Hero POS Middleware and Talabat Partner API, partner access; seen only as search summaries 2027-01-02',
  ],
)
