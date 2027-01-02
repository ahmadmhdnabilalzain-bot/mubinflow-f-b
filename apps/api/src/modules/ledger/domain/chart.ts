import type { AccountGroup, AccountType } from '@mubinflow/contracts'

interface Standard {
  code: string
  en: string
  ar: string
  type: AccountType
  group: AccountGroup
  money?: true
}

const a = (code: string, type: AccountType, group: AccountGroup, en: string, ar: string): Standard => ({
  code,
  type,
  group,
  en,
  ar,
})
const money = (code: string, en: string, ar: string): Standard => ({
  ...a(code, 'asset', 'balance', en, ar),
  money: true,
})

/** The chart every food and beverage business starts with, named the way an owner would say it. */
export const CHART = {
  cash_drawer: money('1010', 'Cash in the tills', 'النقد في أدراج النقد'),
  cash_safe: money('1020', 'Cash in the safe', 'النقد في الخزنة'),
  petty_cash: money('1030', 'Petty cash', 'العهدة النقدية'),
  bank: money('1100', 'Bank', 'البنك'),
  card_clearing: a(
    '1200',
    'asset',
    'balance',
    'Card payments on the way to the bank',
    'مدفوعات البطاقات في الطريق إلى البنك',
  ),
  online_clearing: a(
    '1210',
    'asset',
    'balance',
    'Online payments on the way to the bank',
    'المدفوعات الإلكترونية في الطريق إلى البنك',
  ),
  aggregator_receivable: a(
    '1220',
    'asset',
    'balance',
    'Owed by delivery apps',
    'مستحقات على تطبيقات التوصيل',
  ),
  house_receivable: a('1230', 'asset', 'balance', 'Owed by account customers', 'مستحقات على عملاء الحساب'),
  sales_clearing: a(
    '1240',
    'asset',
    'balance',
    'Bills not yet matched to a payment',
    'حسابات لم تُطابق مع دفعة',
  ),
  chargebacks_disputed: a(
    '1270',
    'asset',
    'balance',
    'Money taken back by card companies, disputed',
    'مبالغ استردتها شركات البطاقات وعليها اعتراض',
  ),
  cheques_received: a('1250', 'asset', 'balance', 'Cheques received, not yet cashed', 'شيكات مستلمة لم تُصرف'),
  cash_other: a(
    '1260',
    'asset',
    'balance',
    'Cash taken from tills, to be explained',
    'نقد مأخوذ من درج النقد بانتظار التوضيح',
  ),
  staff_advances: a('1300', 'asset', 'balance', 'Advances to staff', 'سلف الموظفين'),
  returnable_deposits: a(
    '1610',
    'asset',
    'balance',
    'Deposits on returnable containers',
    'عرابين العبوات المرتجعة',
  ),
  returnable_claims: a(
    '1620',
    'asset',
    'balance',
    'Owed back by suppliers for containers',
    'مبالغ مستحقة من الموردين عن العبوات',
  ),
  inventory: a('1400', 'asset', 'balance', 'Food and drink in stock', 'مخزون الأطعمة والمشروبات'),
  stock_transit: a('1410', 'asset', 'balance', 'Stock moving between branches', 'مخزون منقول بين الفروع'),
  vat_input: a('1500', 'asset', 'balance', 'VAT to claim back', 'ضريبة مدخلات قابلة للاسترداد'),
  prepaid: a(
    '1600',
    'asset',
    'balance',
    'Paid in advance (rent, licences)',
    'مصروفات مدفوعة مقدماً (إيجار ورخص)',
  ),
  equipment: a('1700', 'asset', 'balance', 'Equipment and fit-out', 'المعدات والتجهيزات'),
  accumulated_depreciation: a(
    '1710',
    'asset',
    'balance',
    'Equipment value already used up',
    'مجمع إهلاك المعدات',
  ),

  payables: a('2000', 'liability', 'balance', 'Owed to suppliers', 'مستحقات للموردين'),
  grni: a('2010', 'liability', 'balance', 'Goods received, bill not yet in', 'بضاعة مستلمة لم تصل فاتورتها'),
  consignment_used: a(
    '2015',
    'liability',
    'balance',
    'Consignment used, bill not yet in',
    'بضاعة أمانة مستخدمة لم تصل فاتورتها',
  ),
  accruals: a(
    '2030',
    'liability',
    'balance',
    'Costs owed, bill not yet in',
    'مصروفات مستحقة لم تصل فاتورتها',
  ),
  cheques_issued: a('2020', 'liability', 'balance', 'Cheques given, not yet cashed', 'شيكات صادرة لم تُصرف'),
  wages_payable: a('2100', 'liability', 'balance', 'Wages to pay', 'رواتب مستحقة'),
  gratuity: a('2110', 'liability', 'balance', 'End-of-service benefits', 'مكافأة نهاية الخدمة'),
  pension: a('2120', 'liability', 'balance', 'Pension contributions to pay', 'اشتراكات التقاعد المستحقة'),
  vat_output: a('2200', 'liability', 'balance', 'VAT collected on sales', 'ضريبة القيمة المضافة المحصّلة'),
  fees_payable: a(
    '2220',
    'liability',
    'balance',
    'Municipality and tourism fees to pay',
    'رسوم البلدية والسياحة المستحقة',
  ),
  deposits: a('2300', 'liability', 'balance', 'Guest deposits not yet used', 'عرابين الضيوف غير المستخدمة'),
  gift_cards: a('2310', 'liability', 'balance', 'Gift cards not yet used', 'بطاقات هدايا غير مستخدمة'),
  store_credit: a('2320', 'liability', 'balance', 'Guest credit not yet used', 'أرصدة الضيوف غير المستخدمة'),
  tips_payable: a('2400', 'liability', 'balance', 'Tips belonging to staff', 'إكراميات مستحقة للموظفين'),
  loyalty: a('2500', 'liability', 'balance', 'Loyalty points not yet used', 'نقاط ولاء غير مستخدمة'),
  loans: a('2700', 'liability', 'balance', 'Loans', 'القروض'),
  corporate_tax_payable: a('2800', 'liability', 'balance', 'Corporate tax to pay', 'ضريبة الشركات المستحقة'),

  owner_capital: a('3000', 'equity', 'balance', 'Money the owners put in', 'أموال ضخّها المالكون'),
  owner_drawings: a('3010', 'equity', 'balance', 'Money the owners took out', 'مسحوبات المالكين'),
  retained: a('3100', 'equity', 'balance', 'Profit kept from earlier years', 'أرباح محتجزة من سنوات سابقة'),
  opening: a('3900', 'equity', 'balance', 'Opening balances', 'الأرصدة الافتتاحية'),

  sales_food: a('4000', 'income', 'sales', 'Food sales', 'مبيعات الأطعمة'),
  sales_drinks: a('4010', 'income', 'sales', 'Drink sales', 'مبيعات المشروبات'),
  sales_alcohol: a('4020', 'income', 'sales', 'Alcohol sales', 'مبيعات الكحول'),
  sales_shisha: a('4030', 'income', 'sales', 'Shisha sales', 'مبيعات الشيشة'),
  sales_other: a('4040', 'income', 'sales', 'Other sales', 'مبيعات أخرى'),
  service_charge: a('4100', 'income', 'sales', 'Service charge', 'رسوم الخدمة'),
  other_income: a('4200', 'income', 'sales', 'Other income', 'إيرادات أخرى'),

  food_cost: a('5000', 'expense', 'food', 'Cost of food and drink sold', 'تكلفة الأطعمة والمشروبات المباعة'),
  waste: a('5100', 'expense', 'food', 'Waste', 'الهدر'),
  staff_meals: a('5110', 'expense', 'food', 'Staff meals', 'وجبات الموظفين'),
  stock_differences: a('5120', 'expense', 'food', 'Stock count differences', 'فروقات جرد المخزون'),
  stock_revaluation: a(
    '5130',
    'expense',
    'food',
    'Changes in what stock is worth',
    'تغيّر قيمة المخزون بتغيّر الأسعار',
  ),

  // A credit here: what suppliers pay back on goods already used lowers what those goods cost.
  rebates: a('5140', 'expense', 'food', 'Rebates from suppliers', 'حوافز وخصومات من الموردين'),

  salaries: a('6000', 'expense', 'staff', 'Salaries and wages', 'الرواتب والأجور'),
  gratuity_cost: a('6010', 'expense', 'staff', 'End-of-service cost', 'تكلفة نهاية الخدمة'),
  pension_cost: a('6020', 'expense', 'staff', 'Pension cost', 'تكلفة التقاعد'),
  rent: a('6100', 'expense', 'other', 'Rent', 'الإيجار'),
  utilities: a(
    '6110',
    'expense',
    'other',
    'Electricity, water, gas and internet',
    'الكهرباء والماء والغاز والإنترنت',
  ),
  licences: a('6120', 'expense', 'other', 'Licences, permits and insurance', 'الرخص والتصاريح والتأمين'),
  marketing: a('6130', 'expense', 'other', 'Marketing', 'التسويق'),
  repairs: a('6140', 'expense', 'other', 'Repairs and maintenance', 'الإصلاح والصيانة'),
  cleaning: a('6150', 'expense', 'other', 'Cleaning and hygiene', 'التنظيف والنظافة'),
  card_fees: a('6200', 'expense', 'other', 'Card and payment fees', 'رسوم البطاقات والدفع'),
  chargeback_losses: a('6220', 'expense', 'other', 'Money lost to chargebacks', 'خسائر اعتراضات البطاقات'),
  commission: a('6210', 'expense', 'other', 'Delivery app commission', 'عمولة تطبيقات التوصيل'),
  supplies: a('6300', 'expense', 'other', 'Small equipment and supplies', 'الأدوات واللوازم الصغيرة'),
  professional: a(
    '6310',
    'expense',
    'other',
    'Accountant, legal and other services',
    'المحاسبة والقانون وخدمات أخرى',
  ),
  software: a('6320', 'expense', 'other', 'Software and subscriptions', 'البرامج والاشتراكات'),
  transport: a('6330', 'expense', 'other', 'Transport and fuel', 'النقل والوقود'),
  depreciation: a('6350', 'expense', 'other', 'Wear of equipment (depreciation)', 'إهلاك المعدات'),
  interest: a('6340', 'expense', 'other', 'Loan interest and bank charges', 'فوائد القروض ورسومها'),
  asset_disposal: a(
    '6360',
    'expense',
    'other',
    'Loss or gain on equipment sold or scrapped',
    'ربح أو خسارة بيع أو إتلاف المعدات',
  ),
  fines: a('6370', 'expense', 'other', 'Fines and penalties', 'الغرامات والمخالفات'),
  loyalty_cost: a('6400', 'expense', 'other', 'Loyalty rewards', 'مكافآت الولاء'),
  given_away: a('6410', 'expense', 'other', 'Credit and gift cards given away', 'أرصدة وبطاقات هدايا مجانية'),
  other_costs: a('6900', 'expense', 'other', 'Other costs', 'مصروفات أخرى'),
  containers_lost: a('6906', 'expense', 'other', 'Containers not returned', 'عبوات لم تُرجع'),
  bad_debts: a('6905', 'expense', 'other', 'Bills never paid (bad debts)', 'فواتير لم تُدفع (ديون معدومة)'),
  cash_differences: a('6910', 'expense', 'other', 'Cash over or short', 'عجز أو زيادة النقد'),
  corporate_tax: a('7100', 'expense', 'other', 'Corporate tax', 'ضريبة الشركات'),
} satisfies Record<string, Standard>

export type AccountKey = keyof typeof CHART
