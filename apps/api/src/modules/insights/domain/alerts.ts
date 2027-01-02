import type { AlertKind } from '@mubinflow/contracts'

export interface RuleDefault {
  enabled: boolean
  /** Fils, a print number, minutes or basis points. Null: the rule needs no figure. */
  threshold: number | null
  severity: 'info' | 'warning' | 'critical'
  /** Where the person goes to solve it. */
  link: string
}

/** Sensible for most venues. Low stock is off because stock already tells the people who order it. */
export const ALERT_DEFAULTS: Record<AlertKind, RuleDefault> = {
  high_voids: { enabled: true, threshold: 20_000, severity: 'warning', link: '/reports/voids' },
  void_after_bill: { enabled: true, threshold: null, severity: 'critical', link: '/reports/voids' },
  reprints: { enabled: true, threshold: 3, severity: 'warning', link: '/reports/voids' },
  discount_cluster: { enabled: true, threshold: 5, severity: 'warning', link: '/reports/discounts' },
  guest_cluster: { enabled: true, threshold: 4, severity: 'warning', link: '/reports/staff' },
  cash_short: { enabled: true, threshold: 2_000, severity: 'critical', link: '/money/shifts' },
  late_orders: { enabled: true, threshold: 15, severity: 'warning', link: '/pos/kitchen' },
  below_cost: { enabled: true, threshold: null, severity: 'warning', link: '/reports/profit_dishes' },
  price_rise: { enabled: true, threshold: 1_000, severity: 'warning', link: '/stock/recipes' },
  low_stock: { enabled: false, threshold: null, severity: 'warning', link: '/stock' },
  device_offline: { enabled: true, threshold: 30, severity: 'warning', link: '/settings/devices' },
  server_offline: { enabled: true, threshold: 15, severity: 'critical', link: '/settings/servers' },
  open_remarks: { enabled: true, threshold: null, severity: 'warning', link: '/compliance/inspection' },
}

/** "1,234.50", for the sentence of an alert. Western digits in both languages, as on receipts. */
export const dirhams = (fils: number): string =>
  (fils / 100).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** True when the new price is more than riseBp above the old one. */
export const rose = (before: number, now: number, riseBp: number): boolean =>
  before > 0 && (now - before) * 10_000 > before * riseBp
