import { partnerOnly } from '../partner-only.ts'

export default partnerOnly(
  'deliveroo',
  { en: 'Deliveroo', ar: 'Deliveroo' },
  {
    en: 'Deliveroo gives its interface only to approved partners. Apply through your account manager. Until then type the orders in, or connect through a middleman that carries this app.',
    ar: 'لا تتيح Deliveroo واجهتها إلا للشركاء المعتمدين. قدّموا الطلب عبر مدير حسابكم. وحتى ذلك الحين أدخلوا الطلبات يدوياً، أو اربطوا عبر وسيط يشمل هذا التطبيق.',
  },
  ['api-docs.deliveroo.com could not be opened; partner access. Search summaries only, 2027-01-02'],
)
