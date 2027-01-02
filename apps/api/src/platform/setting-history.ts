/**
 * The settings a person can change on a screen and may take back for a day. Not here: what the system keeps for itself.
 * blockedBy: what may already stand on the value, after which it can only be changed again on its own screen.
 */
import type { EventName } from '@mubinflow/contracts'

const SALE: EventName[] = ['tax.invoice_issued', 'tax.credit_note_issued']
const MONEY: EventName[] = ['payments.captured', 'payments.refunded']
const PAYROLL: EventName[] = ['people.payroll_approved']

export const REVERSIBLE: Record<string, { blockedBy?: EventName[] }> = {
  'ai.settings': {},
  'catalog.auto_sold_out': {},
  'catalog.languages': {},
  'catalog.made_pictures': {},
  'catalog.menu_style': {},
  'catalog.stock_follow': {},
  'channels.courier_rule': {},
  'channels.delivery_proof': {},
  'channels.driver_rules': {},
  'compliance.limits': {},
  'compliance.serving': { blockedBy: SALE },
  'compliance.thawing': {},
  'consumer.notice': {},
  'devices.receipts': {},
  'devices.scale_labels': {},
  'guests.loyalty': { blockedBy: ['guests.points_changed'] },
  'guests.marketing': {},
  'guests.rhythm': {},
  'guests.subscription_pause': { blockedBy: ['guests.credit_changed'] },
  'identity.two_step_required': {},
  'inbox.settings': {},
  'insights.cameras': {},
  'insights.fees': {},
  'ledger.corporate_tax': { blockedBy: ['ledger.period_locked'] },
  'ledger.settings': { blockedBy: ['ledger.period_locked', ...SALE] },
  'nightlife.settings': { blockedBy: SALE },
  'ordering.guest_pause': {},
  'ordering.guests': {},
  'ordering.offer': {},
  'ordering.settings': {},
  'ordering.surplus': {},
  'payments.till': { blockedBy: MONEY },
  'people.attendance': { blockedBy: PAYROLL },
  'people.hiring': {},
  'people.payroll': { blockedBy: PAYROLL },
  'privacy.settings': { blockedBy: ['guests.erased'] },
  'purchasing.settings': {},
  'purchasing.whatsapp_template': {},
  'segments.audit_questions': {},
  'segments.buffet': {},
  'segments.cashless': { blockedBy: MONEY },
  'segments.hotel': {},
  'segments.kitchen': {},
  'segments.markdown': {},
  'segments.scale': {},
  'stock.costing': { blockedBy: ['stock.sale_costed'] },
  'stock.unit_places': {},
  'tax.choices': { blockedBy: SALE },
  'tax.einvoicing': { blockedBy: SALE },
  'tax.group': { blockedBy: SALE },
  'tax.intercompany': { blockedBy: SALE },
  'tax.refund_claims': { blockedBy: SALE },
}
