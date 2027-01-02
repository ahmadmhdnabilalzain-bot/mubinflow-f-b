import { IMPORT_COLUMNS, type ImportKind } from '@mubinflow/contracts'

/**
 * Headings that mean a column, as they are written in files from other systems and by people, in English and Arabic.
 * For Loyverse item files the headings are the ones its help pages name. They are only a first guess: the person
 * sees every match and can change it.
 */
const SYNONYMS: Record<string, string[]> = {
  name: [
    'item name',
    'product name',
    'product',
    'item',
    'customer name',
    'supplier name',
    'vendor name',
    'ingredient',
    'الاسم',
    'اسم الصنف',
  ],
  nameAr: [
    'arabic name',
    'name arabic',
    'name (arabic)',
    'name_localized',
    'localized name',
    'الاسم بالعربية',
  ],
  section: ['category', 'category name', 'menu category', 'group', 'القسم', 'الفئة'],
  sectionAr: ['category arabic', 'arabic category', 'القسم بالعربية'],
  description: ['details', 'item description', 'الوصف'],
  price: ['default price', 'selling price', 'sale price', 'unit price', 'rate', 'السعر'],
  barcode: ['bar code', 'الباركود'],
  sku: ['item code', 'code', 'product code'],
  calories: ['kcal', 'السعرات'],
  allergens: ['allergen', 'مسببات الحساسية'],
  sizes: ['size', 'variants', 'variant', 'portions', 'الأحجام'],
  choice: ['options', 'option', 'choose one', 'الخيارات'],
  extras: ['add-ons', 'addons', 'add ons', 'modifiers', 'toppings', 'الإضافات'],
  contactName: ['contact', 'contact person', 'جهة الاتصال'],
  phone: ['mobile', 'phone number', 'mobile number', 'telephone', 'contact number', 'الهاتف', 'الجوال'],
  email: ['email address', 'e-mail', 'البريد الإلكتروني'],
  trn: ['tax number', 'tax registration number', 'vat number', 'الرقم الضريبي'],
  licenceNo: ['licence number', 'license number', 'trade licence', 'رقم الرخصة'],
  licenceExpiresOn: ['licence expiry', 'license expiry', 'انتهاء الرخصة'],
  termsDays: ['payment terms', 'credit days', 'أيام الدفع'],
  unit: ['uom', 'unit of measure', 'storage unit', 'الوحدة'],
  category: ['الصنف'],
  openingQty: ['opening stock', 'stock', 'quantity', 'qty', 'in stock', 'الرصيد', 'الكمية'],
  openingPrice: ['cost', 'average cost', 'unit cost', 'cost price', 'purchase price', 'التكلفة'],
  reorderLevel: ['reorder level', 'low stock', 'minimum stock', 'par level', 'حد الطلب'],
  usablePercent: ['yield', 'usable %', 'usable percent'],
  dish: ['menu item', 'item name', 'product', 'product name', 'الطبق'],
  ingredient: ['ingredient name', 'raw material', 'المكوّن', 'المكون'],
  quantity: ['qty', 'الكمية'],
  birthday: ['date of birth', 'birth date', 'dob', 'تاريخ الميلاد'],
  language: ['اللغة'],
  tags: ['tag', 'group', 'الوسوم'],
  note: ['notes', 'comment', 'ملاحظة'],
  companyName: ['company', 'الشركة'],
  marketing: ['offers', 'subscribed', 'opt in'],
  code: ['card number', 'card no', 'gift card number', 'gift card code', 'رقم البطاقة'],
  balance: ['amount', 'remaining', 'remaining balance', 'الرصيد'],
  expiresOn: ['expiry', 'expiry date', 'valid until', 'تاريخ الانتهاء'],
  points: ['points balance', 'loyalty points', 'النقاط'],
  role: ['system role', 'access', 'الصلاحية'],
  job: ['job title', 'position', 'designation', 'الوظيفة'],
  startDate: ['joining date', 'date of joining', 'hire date', 'تاريخ المباشرة', 'تاريخ الالتحاق'],
  weeklyHours: ['hours per week', 'ساعات الأسبوع'],
  basic: ['basic salary', 'basic', 'salary', 'الراتب الأساسي'],
  housing: ['housing allowance', 'hra', 'بدل السكن'],
  transport: ['transport allowance', 'بدل المواصلات'],
  otherPay: ['other allowance', 'other allowances', 'بدلات أخرى'],
  pin: ['passcode', 'الرمز السري'],
}

const tidy = (heading: string) => heading.trim().toLowerCase().replace(/\s+/g, ' ')

/** Which heading of the file goes with each column, as a first guess. One heading is used once. */
export function guessMatches(
  kind: ImportKind,
  headings: readonly string[],
  labels: Record<string, string>,
): Record<string, number> {
  const names = headings.map(tidy)
  const taken = new Set<number>()
  const matches: Record<string, number> = {}
  const claim = (key: string, wanted: string[]) => {
    if (matches[key] !== undefined) return
    const at = names.findIndex((name, i) => !taken.has(i) && wanted.includes(name))
    if (at < 0) return
    matches[key] = at
    taken.add(at)
  }
  // Exact names first, for every column, so that a loose word never takes a heading meant for another.
  for (const { key } of IMPORT_COLUMNS[kind]) claim(key, [tidy(key), tidy(labels[key] ?? '')])
  for (const { key } of IMPORT_COLUMNS[kind]) claim(key, SYNONYMS[key] ?? [])
  return matches
}
