import type { Permission } from '@mubinflow/contracts'

/** The first ten things each role does, each with the page to do it on. The words are in the guides locale. */

export const GUIDE_ROLES = ['owner', 'manager', 'cashier', 'waiter', 'kitchen', 'accountant'] as const
export type GuideRole = (typeof GUIDE_ROLES)[number]

export interface GuideStep {
  key: string
  /** The page's address, as in its route. */
  path: string
  /** What the page asks for, so that a step somebody may not open says so. */
  permission?: Permission
}

export const GUIDES: Record<GuideRole, readonly GuideStep[]> = {
  owner: [
    { key: 'today', path: '' },
    { key: 'company', path: 'settings/company', permission: 'identity.manage_company' },
    { key: 'charges', path: 'settings/charges', permission: 'tax.view' },
    { key: 'menu', path: 'menu/menus', permission: 'catalog.view_menu' },
    { key: 'floor', path: 'floor', permission: 'floor.manage' },
    { key: 'people', path: 'settings/people', permission: 'identity.manage_users' },
    { key: 'devices', path: 'settings/devices', permission: 'identity.manage_devices' },
    { key: 'profit', path: 'money/profit', permission: 'ledger.view' },
    { key: 'actions', path: 'reports/actions', permission: 'insights.view' },
    { key: 'alerts', path: 'settings/alerts', permission: 'insights.manage_alerts' },
  ],
  manager: [
    { key: 'today', path: '' },
    { key: 'approvals', path: 'approvals' },
    { key: 'rota', path: 'team/rota', permission: 'people.plan_rota' },
    { key: 'attendance', path: 'team/attendance', permission: 'people.manage_attendance' },
    { key: 'sales', path: 'pos/sales', permission: 'payments.take' },
    { key: 'soldout', path: 'sold-out', permission: 'catalog.mark_sold_out' },
    { key: 'count', path: 'stock/count', permission: 'stock.count' },
    { key: 'shifts', path: 'money/shifts', permission: 'payments.view' },
    { key: 'feedback', path: 'guests/feedback', permission: 'guests.view' },
    { key: 'checks', path: 'safety', permission: 'compliance.record' },
  ],
  cashier: [
    { key: 'practice', path: 'pos/practice', permission: 'ordering.take_orders' },
    { key: 'open', path: 'pos/shift', permission: 'payments.take' },
    { key: 'counter', path: 'pos/counter', permission: 'payments.take' },
    { key: 'tables', path: 'pos', permission: 'ordering.take_orders' },
    { key: 'sales', path: 'pos/sales', permission: 'payments.take' },
    { key: 'doubts', path: 'pos/doubts', permission: 'payments.take' },
    { key: 'gifts', path: 'pos/gift-cards', permission: 'payments.take' },
    { key: 'deposits', path: 'pos/deposits', permission: 'payments.take' },
    { key: 'drawer', path: 'pos/till', permission: 'payments.take' },
    { key: 'close', path: 'pos/shift', permission: 'payments.take' },
  ],
  waiter: [
    { key: 'practice', path: 'pos/practice', permission: 'ordering.take_orders' },
    { key: 'tables', path: 'pos', permission: 'ordering.take_orders' },
    { key: 'order', path: 'pos', permission: 'ordering.take_orders' },
    { key: 'allergy', path: 'pos', permission: 'ordering.take_orders' },
    { key: 'bill', path: 'pos', permission: 'ordering.take_orders' },
    { key: 'soldout', path: 'pos', permission: 'ordering.take_orders' },
    { key: 'guest', path: 'find-guest', permission: 'guests.find' },
    { key: 'spare', path: 'pos/take-over', permission: 'ordering.take_orders' },
    { key: 'checks', path: 'safety', permission: 'compliance.record' },
    { key: 'my', path: 'my', permission: 'people.self' },
  ],
  kitchen: [
    { key: 'screen', path: 'pos/kitchen', permission: 'ordering.run_kitchen' },
    { key: 'allergy', path: 'pos/kitchen', permission: 'ordering.run_kitchen' },
    { key: 'ready', path: 'pos/kitchen', permission: 'ordering.run_kitchen' },
    { key: 'recipes', path: 'pos/recipes', permission: 'stock.recipe_book' },
    { key: 'soldout', path: 'sold-out', permission: 'catalog.mark_sold_out' },
    { key: 'waste', path: 'stock/log', permission: 'stock.waste' },
    { key: 'count', path: 'stock/count', permission: 'stock.count' },
    { key: 'receive', path: 'purchasing/receive', permission: 'purchasing.receive' },
    { key: 'request', path: 'purchasing/requests', permission: 'purchasing.request' },
    { key: 'checks', path: 'safety', permission: 'compliance.record' },
  ],
  accountant: [
    { key: 'invoices', path: 'money/invoices', permission: 'tax.view' },
    { key: 'vat', path: 'money/vat', permission: 'ledger.view' },
    { key: 'accounts', path: 'money/accounts', permission: 'ledger.view' },
    { key: 'bills', path: 'purchasing/bills', permission: 'purchasing.view' },
    { key: 'pay', path: 'money/pay-suppliers', permission: 'ledger.pay_suppliers' },
    { key: 'expenses', path: 'money/expenses', permission: 'ledger.record_expenses' },
    { key: 'bank', path: 'money/bank', permission: 'ledger.manage' },
    { key: 'shifts', path: 'money/shifts', permission: 'payments.view' },
    { key: 'payouts', path: 'money/payouts', permission: 'payments.settle' },
    { key: 'close', path: 'money/month-end', permission: 'ledger.view' },
  ],
}
