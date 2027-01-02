import { z } from 'zod'
import type { Permission } from '../permissions.ts'
import { endpoint } from './endpoint.ts'
import { Ok } from './fields.ts'

/**
 * Every kind of alert, with the few words that may show on a locked screen: never a name, an amount or an allergy. The
 * permission says who can receive it; null means it is only ever sent to the person it is about.
 */
export const NOTICE_KINDS: Record<string, { permission: Permission | null; en: string; ar: string }> = {
  'insights.high_voids': {
    permission: 'insights.receive_alerts',
    en: 'Many cancellations',
    ar: 'إلغاءات كثيرة',
  },
  'insights.void_after_bill': {
    permission: 'insights.receive_alerts',
    en: 'Cancelled after the bill',
    ar: 'إلغاء بعد الحساب',
  },
  'insights.reprints': {
    permission: 'insights.receive_alerts',
    en: 'Bill printed again and again',
    ar: 'تكرار طباعة الحساب',
  },
  'insights.cash_short': { permission: 'insights.receive_alerts', en: 'Drawer short', ar: 'عجز في الدرج' },
  'insights.late_orders': { permission: 'insights.receive_alerts', en: 'Late orders', ar: 'طلبات متأخرة' },
  'insights.below_cost': {
    permission: 'insights.receive_alerts',
    en: 'Sold below cost',
    ar: 'بيع بأقل من التكلفة',
  },
  'insights.price_rise': {
    permission: 'insights.receive_alerts',
    en: 'Supplier price went up',
    ar: 'ارتفاع سعر المورّد',
  },
  'insights.low_stock': { permission: 'insights.receive_alerts', en: 'Running low', ar: 'مخزون منخفض' },
  'insights.device_offline': {
    permission: 'insights.receive_alerts',
    en: 'A screen is offline',
    ar: 'شاشة غير متصلة',
  },
  'insights.server_offline': {
    permission: 'insights.receive_alerts',
    en: 'The venue server is offline',
    ar: 'خادم الفرع غير متصل',
  },
  'insights.summary': { permission: 'insights.view', en: 'Daily summary', ar: 'الملخص اليومي' },
  'insights.summary_missing': {
    permission: 'insights.view',
    en: 'A day has not come in',
    ar: 'لم يصل يوم أحد الفروع',
  },
  'insights.summary_profit': {
    permission: 'ledger.view',
    en: 'Daily summary with profit',
    ar: 'الملخص اليومي مع الربح',
  },
  'insights.report_ready': {
    permission: 'insights.view',
    en: 'A scheduled report is ready',
    ar: 'تقرير مجدول جاهز',
  },
  'stock.low': { permission: 'stock.manage', en: 'Running low', ar: 'مخزون منخفض' },
  'stock.cold_risk': {
    permission: 'stock.view_cost',
    en: 'A fridge or freezer is too warm',
    ar: 'حرارة ثلاجة أو فريزر أعلى من الحد',
  },
  'stock.low_several': { permission: 'stock.manage', en: 'Running low', ar: 'مخزون منخفض' },
  'stock.low_list': { permission: 'stock.manage', en: 'What to order this morning', ar: 'قائمة الطلب صباحاً' },
  'stock.expiring': {
    permission: 'stock.manage',
    en: 'Goods about to expire',
    ar: 'مواد قاربت على الانتهاء',
  },
  'purchasing.price_differs': {
    permission: 'purchasing.approve_order',
    en: 'Delivered at a price unlike the order',
    ar: 'وصل التوريد بسعر يخالف الطلب',
  },
  'stock.count_ready': {
    permission: 'stock.approve_count',
    en: 'A stock count to approve',
    ar: 'جرد بانتظار الاعتماد',
  },
  'stock.dish_cost_up': {
    permission: 'stock.view_cost',
    en: 'A dish costs more to make',
    ar: 'ارتفاع تكلفة طبق',
  },
  'stock.bill_dearer': {
    permission: 'stock.view_cost',
    en: 'A supplier bill is dearer than usual',
    ar: 'فاتورة مورّد أغلى من المعتاد',
  },
  'stock.bill_dearer_dishes': {
    permission: 'stock.view_cost',
    en: 'A dearer bill puts dishes over their cost target',
    ar: 'فاتورة مورّد أغلى ترفع تكلفة أطباق فوق المستهدف',
  },
  'stock.transfer_requested': {
    permission: 'stock.transfer',
    en: 'Stock requested by a branch',
    ar: 'طلب مخزون من فرع',
  },
  'stock.transfer_sent': { permission: 'stock.transfer', en: 'Stock on its way', ar: 'مخزون في الطريق' },
  'stock.transfer_refused': {
    permission: 'stock.transfer',
    en: 'Stock refused by a branch',
    ar: 'رفض مخزون من فرع',
  },
  'stock.decide': {
    permission: 'stock.manage',
    en: 'Two versions to choose between',
    ar: 'نسختان للاختيار بينهما',
  },
  'purchasing.order_to_approve': {
    permission: 'purchasing.approve_order',
    en: 'A purchase order to approve',
    ar: 'أمر شراء بانتظار الاعتماد',
  },
  'purchasing.request_made': {
    permission: 'purchasing.order',
    en: 'Something was asked to be bought',
    ar: 'طلب شراء جديد',
  },
  'catalog.stock_out': {
    permission: 'catalog.mark_sold_out',
    en: 'Off the menu, out of stock',
    ar: 'أصناف خرجت من قائمة الطعام لنفادها',
  },
  'catalog.stock_ask': {
    permission: 'catalog.mark_sold_out',
    en: 'Take these off the menu?',
    ar: 'هل تُزال هذه الأصناف من قائمة الطعام؟',
  },
  'catalog.stock_count': {
    permission: 'catalog.mark_sold_out',
    en: 'A stock figure needs counting',
    ar: 'رصيد مخزون يحتاج إلى جرد',
  },
  'purchasing.supplier_sent': {
    permission: 'purchasing.order',
    en: 'A supplier sent something',
    ar: 'أرسل مورّد شيئاً',
  },
  'purchasing.order_confirmed': {
    permission: 'purchasing.order',
    en: 'A supplier confirmed an order',
    ar: 'مورّد أكّد طلباً',
  },
  'purchasing.licence_expiring': {
    permission: 'purchasing.suppliers',
    en: 'A supplier licence is expiring',
    ar: 'رخصة مورّد قاربت على الانتهاء',
  },
  'purchasing.returnables_due': {
    permission: 'purchasing.receive',
    en: 'Containers should go back to the supplier',
    ar: 'عبوات يجب إرجاعها إلى المورّد',
  },
  'purchasing.standing_made': {
    permission: 'purchasing.order',
    en: 'A standing order was made',
    ar: 'أُنشئ أمر شراء متكرر',
  },
  'ledger.bills_due': {
    permission: 'ledger.pay_suppliers',
    en: 'Supplier bills are due',
    ar: 'فواتير موردين مستحقة',
  },
  'ledger.cash_low': {
    permission: 'ledger.view',
    en: 'Cash is running short',
    ar: 'السيولة توشك على النفاد',
  },
  'tax.registration_voluntary': {
    permission: 'tax.file_returns',
    en: 'You may register for VAT',
    ar: 'يمكنك التسجيل في ضريبة القيمة المضافة',
  },
  'tax.registration_near': {
    permission: 'tax.file_returns',
    en: 'Sales are close to the VAT registration limit',
    ar: 'المبيعات قاربت حد التسجيل الضريبي',
  },
  'tax.registration_mandatory': {
    permission: 'tax.file_returns',
    en: 'You must register for VAT',
    ar: 'يجب عليك التسجيل في ضريبة القيمة المضافة',
  },
  'tax.vat_return_due': {
    permission: 'tax.file_returns',
    en: 'The VAT return is due soon',
    ar: 'موعد إقرار ضريبة القيمة المضافة يقترب',
  },
  'tax.vat_return_overdue': {
    permission: 'tax.file_returns',
    en: 'The VAT return is late',
    ar: 'تأخر إقرار ضريبة القيمة المضافة',
  },
  'tax.einvoice_due': {
    permission: 'tax.manage_einvoicing',
    en: 'E-invoices must be sent soon',
    ar: 'فواتير إلكترونية يجب إرسالها قريباً',
  },
  'tax.einvoice_overdue': {
    permission: 'tax.manage_einvoicing',
    en: 'E-invoices are late',
    ar: 'فواتير إلكترونية متأخرة',
  },
  'ledger.corporate_tax_due': {
    permission: 'ledger.manage',
    en: 'The corporate tax return is due',
    ar: 'موعد إقرار ضريبة الشركات',
  },
  'tax.einvoice_problem': {
    permission: 'tax.manage_einvoicing',
    en: 'An e-invoice was refused',
    ar: 'رُفضت فاتورة إلكترونية',
  },
  'payments.deposit_unconfirmed': {
    permission: 'payments.settle',
    en: 'A bank deposit without its slip',
    ar: 'إيداع بنكي بلا قسيمة',
  },
  'payments.deposit_differs': {
    permission: 'payments.settle',
    en: 'The bank got another amount',
    ar: 'المبلغ المودع مختلف',
  },
  'channels.order_escalated': {
    permission: 'channels.manage',
    en: 'A delivery order is still unanswered',
    ar: 'طلب توصيل ما زال دون رد',
  },
  'channels.left_before_ready': {
    permission: 'ordering.run_kitchen',
    en: 'A driver left before the food was marked ready',
    ar: 'غادر السائق قبل تعليم الطلب جاهزاً',
  },
  'channels.prices_by_hand': {
    permission: 'channels.manage',
    en: 'Prices changed: update them on a delivery app',
    ar: 'تغيّرت الأسعار: حدّثها في تطبيق التوصيل',
  },
  'payments.cash_difference': {
    permission: 'payments.shifts',
    en: 'A drawer does not add up',
    ar: 'فرق في درج النقد',
  },
  'payments.in_doubt': { permission: 'payments.resolve', en: 'A payment in doubt', ar: 'دفعة غير مؤكدة' },
  'payments.treat_to_return': {
    permission: 'payments.refund',
    en: 'A treat to give back by hand',
    ar: 'ضيافة يجب ردها يدوياً',
  },
  'ordering.guest_order': {
    permission: 'ordering.take_orders',
    en: 'A guest ordered from their phone',
    ar: 'طلب ضيف من هاتفه',
  },
  'ordering.guest_call': {
    permission: 'ordering.take_orders',
    en: 'A table is calling',
    ar: 'طاولة تنادي',
  },
  'ordering.guest_bill': {
    permission: 'ordering.take_orders',
    en: 'A table wants its bill',
    ar: 'طاولة تطلب الحساب',
  },
  'ordering.table_waiting_order': {
    permission: 'ordering.take_orders',
    en: 'A table has not ordered yet',
    ar: 'طاولة لم تطلب بعد',
  },
  'ordering.table_waiting_food': {
    permission: 'ordering.take_orders',
    en: 'A table is waiting for its food',
    ar: 'طاولة تنتظر طعامها',
  },
  'ordering.table_waiting_bill': {
    permission: 'ordering.take_orders',
    en: 'A table is waiting for its bill',
    ar: 'طاولة تنتظر حسابها',
  },
  'ordering.guest_allergy': {
    permission: 'ordering.take_orders',
    en: 'A guest told of an allergy',
    ar: 'ضيف أبلغ عن حساسية',
  },
  'ordering.guest_allergy_served': {
    permission: 'ordering.take_orders',
    en: 'A guest told of an allergy after food was served',
    ar: 'ضيف أبلغ عن حساسية بعد تقديم الطعام',
  },
  'ordering.guest_seated': {
    permission: 'ordering.take_orders',
    en: 'A guest opened a table',
    ar: 'ضيف فتح طاولة',
  },
  'ordering.guest_codes_limit': {
    permission: 'ordering.setup',
    en: 'Too many sign-in codes asked',
    ar: 'طلبات رموز كثيرة',
  },
  'reservations.no_table_left': {
    permission: 'reservations.manage',
    en: 'A booking has no table',
    ar: 'حجز بلا طاولة',
  },
  'reservations.allergy_changed': {
    permission: 'reservations.manage',
    en: 'A guest changed their allergies',
    ar: 'ضيف غيّر بيانات الحساسية',
  },
  'reservations.ahead_take_again': {
    permission: 'reservations.manage',
    en: 'A party brought back needs its food ordered again',
    ar: 'مجموعة أُعيد حجزها وتحتاج إلى طلب طعامها من جديد',
  },
  'segments.private_request': {
    permission: 'segments.catering',
    en: 'A guest asks for a private event',
    ar: 'ضيف يطلب مناسبة خاصة',
  },
  'segments.event_paid_online': {
    permission: 'segments.catering',
    en: 'A client paid for an event online',
    ar: 'عميل دفع لمناسبة عبر الإنترنت',
  },
  'reservations.request': {
    permission: 'reservations.manage',
    en: 'A booking waits for your yes',
    ar: 'حجز ينتظر موافقتكم',
  },
  'reservations.occasion': {
    permission: 'reservations.manage',
    en: 'A guest booked for an occasion',
    ar: 'ضيف حجز لمناسبة',
  },
  'reservations.ahead_started': {
    permission: 'reservations.manage',
    en: 'Food of a cancelled booking is being made',
    ar: 'طعام حجز ملغى قيد التحضير',
  },
  'inbox.missed_call': { permission: 'inbox.reply', en: 'Missed call', ar: 'مكالمة فائتة' },
  'inbox.needs_person': {
    permission: 'inbox.reply',
    en: 'A conversation needs a person',
    ar: 'محادثة تحتاج موظفاً',
  },
  'guests.overspent_card': {
    permission: 'guests.credit',
    en: 'A gift card overspent',
    ar: 'تجاوز رصيد بطاقة هدية',
  },
  'guests.overspent_points': {
    permission: 'guests.loyalty',
    en: 'Points overspent',
    ar: 'تجاوز رصيد النقاط',
  },
  'guests.slipping': { permission: 'guests.view', en: 'A regular has stopped coming', ar: 'ضيف دائم انقطع' },
  'guests.slipping_many': {
    permission: 'guests.view',
    en: 'Regulars have stopped coming',
    ar: 'ضيوف دائمون انقطعوا',
  },
  'compliance.batch_blocked': {
    permission: 'compliance.record',
    en: 'A batch must not be used',
    ar: 'دفعة يُمنع استخدامها',
  },
  'compliance.check_failed': {
    permission: 'compliance.manage',
    en: 'A food safety check failed',
    ar: 'فشل فحص سلامة الغذاء',
  },
  'compliance.checks_missed': {
    permission: 'compliance.manage',
    en: 'Safety checks were missed',
    ar: 'فحوص سلامة لم تُنجز',
  },
  'compliance.incident_reported': {
    permission: 'compliance.manage',
    en: 'An incident was reported',
    ar: 'تم الإبلاغ عن حادثة',
  },
  'compliance.food_overdue': {
    permission: 'compliance.record',
    en: 'Food is past its safe time',
    ar: 'طعام تجاوز الوقت الآمن',
  },
  'compliance.ramadan_confirm': {
    permission: 'compliance.manage',
    en: 'Confirm this year’s Ramadan rules',
    ar: 'أكّد قواعد رمضان لهذا العام',
  },
  'compliance.received_warm': {
    permission: 'compliance.manage',
    en: 'Goods arrived too warm',
    ar: 'وصلت بضاعة بحرارة مرتفعة',
  },
  'compliance.violation_overdue': {
    permission: 'compliance.manage',
    en: 'A violation is overdue',
    ar: 'مخالفة تأخر علاجها',
  },
  'compliance.fine_due': { permission: 'compliance.manage', en: 'A fine is due', ar: 'موعد غرامة يقترب' },
  'compliance.fine_late': { permission: 'compliance.manage', en: 'A fine is late', ar: 'غرامة تأخر سدادها' },
  'nightlife.last_call': {
    permission: 'nightlife.floor',
    en: 'Time to call last orders',
    ar: 'حان وقت الطلب الأخير',
  },
  'nightlife.coal': { permission: 'nightlife.floor', en: 'Shisha needs coal', ar: 'الشيشة تحتاج فحماً' },
  'nightlife.session_over': {
    permission: 'nightlife.floor',
    en: 'A session has run out',
    ar: 'انتهت مدة الجلسة',
  },
  'nightlife.shortfall': {
    permission: 'nightlife.manage',
    en: 'A table is below its minimum spend',
    ar: 'طاولة دون الحد الأدنى',
  },
  'nightlife.release_by_hand': {
    permission: 'nightlife.floor',
    en: 'Release a card hold on the terminal',
    ar: 'حرّر حجز البطاقة على جهاز البطاقات',
  },
  'nightlife.take_by_hand': {
    permission: 'nightlife.floor',
    en: 'Take held money on the card terminal',
    ar: 'اسحب المبلغ المحجوز من جهاز البطاقات',
  },
  'nightlife.car_stays': {
    permission: 'nightlife.door',
    en: 'A guest leaves their car here tonight',
    ar: 'ضيف يترك سيارته هنا الليلة',
  },
  'nightlife.car_asked': {
    permission: 'nightlife.door',
    en: 'A guest asks for their car',
    ar: 'ضيف يطلب سيارته',
  },
  'nightlife.crowd': {
    permission: 'nightlife.manage',
    en: 'The venue is nearly full',
    ar: 'المكان يقترب من الامتلاء',
  },
  'nightlife.walkout': {
    permission: 'nightlife.manage',
    en: 'A table left without paying',
    ar: 'طاولة غادرت دون دفع',
  },
  'devices.print_unsure': {
    permission: 'devices.print',
    en: 'A print may not have come out',
    ar: 'قد لا تكون الطباعة تمت',
  },
  'people.correction_waiting': {
    permission: 'people.manage_attendance',
    en: 'An attendance correction to approve',
    ar: 'تصحيح حضور بانتظار الاعتماد',
  },
  'people.leave_waiting': {
    permission: 'people.approve_leave',
    en: 'A leave request to answer',
    ar: 'طلب إجازة بانتظار الرد',
  },
  'people.swap_waiting': {
    permission: 'people.plan_rota',
    en: 'A shift swap to approve',
    ar: 'تبديل وردية بانتظار الاعتماد',
  },
  'people.tasks_open': {
    permission: 'people.manage_tasks',
    en: 'Checklist tasks still open',
    ar: 'مهام لم تُنجز بعد',
  },
  'people.applicant': {
    permission: 'people.manage_staff',
    en: 'Somebody applied for a job',
    ar: 'تقدّم أحدهم لوظيفة',
  },
  'people.message': { permission: null, en: 'A message from the team', ar: 'رسالة من الفريق' },
  'people.lesson': { permission: null, en: 'A short lesson for you', ar: 'درس قصير لك' },
  'people.payslip_ready': { permission: null, en: 'Your payslip is ready', ar: 'قسيمة راتبك جاهزة' },
  'people.rota_published': { permission: null, en: 'Your rota is published', ar: 'نُشر جدول وردياتك' },
  'people.shift_removed': {
    permission: null,
    en: 'One of your shifts was removed',
    ar: 'أُلغيت إحدى وردياتك',
  },
  'sync.late_records': {
    permission: 'sync.manage',
    en: 'Records arrived late from a venue',
    ar: 'وصلت سجلات متأخرة من الفرع',
  },
}

export const NOTICE_CHANNELS = ['inApp', 'push', 'email', 'whatsapp'] as const
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number]

export const NoticeChoice = z.object({
  kind: z.string().max(80),
  inApp: z.boolean(),
  push: z.boolean(),
  email: z.boolean(),
  whatsapp: z.boolean(),
})
export type NoticeChoice = z.infer<typeof NoticeChoice>

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/** Nothing reaches the phone or mail between these times, except what is urgent. */
export const QuietHours = z.object({ from: Time.nullable(), to: Time.nullable() })
export type QuietHours = z.infer<typeof QuietHours>

export const MyNotices = z.object({
  choices: z.array(NoticeChoice),
  quiet: QuietHours,
  /** What the system could reach this person by, and what is missing. */
  email: z.string().nullable(),
  phone: z.string().nullable(),
  mailConnected: z.boolean(),
  messagesConnected: z.boolean(),
  /** Public key for the browser to subscribe with. */
  pushKey: z.string(),
  devices: z.int(),
})
export type MyNotices = z.infer<typeof MyNotices>

export const PushSubscriptionInput = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
})
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInput>

export const noticesApi = {
  mine: endpoint({
    method: 'GET',
    path: '/notices/mine',
    summary: 'How I am told about things',
    access: 'session',
    only: 'cloud',
    response: MyNotices,
  }),
  saveChoice: endpoint({
    method: 'PUT',
    path: '/notices/choice',
    summary: 'Choose how one kind of alert reaches me',
    access: 'session',
    only: 'cloud',
    body: NoticeChoice,
    response: Ok,
  }),
  saveQuiet: endpoint({
    method: 'PUT',
    path: '/notices/quiet',
    summary: 'Set my quiet hours',
    access: 'session',
    only: 'cloud',
    body: QuietHours,
    response: Ok,
  }),
  subscribe: endpoint({
    method: 'POST',
    path: '/notices/push',
    summary: 'Send alerts to this phone or computer',
    access: 'session',
    only: 'cloud',
    body: PushSubscriptionInput,
    response: Ok,
  }),
  unsubscribe: endpoint({
    method: 'POST',
    path: '/notices/push/remove',
    summary: 'Stop sending alerts to this phone or computer',
    access: 'session',
    only: 'cloud',
    body: z.object({ endpoint: z.string().max(1000) }),
    response: Ok,
  }),
}
