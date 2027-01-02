/**
 * What of a record a person is shown when it was changed in two places, and what they may set back by hand.
 * Words for everything shown are in the screens' `sync` texts; a test fails for a table or field without them.
 */

/** Never shown: keys, codes, passwords and what is only there for the program itself. */
const SECRET = /sealed|secret|_hash$|token$/
const NEVER = new Set([
  'id',
  'company_id',
  'created_at',
  'updated_at',
  'row_version',
  'row_node',
  'link_key',
  'request_key',
  'signature',
  'public_key',
  'success_url',
  'cancel_url',
  'search',
  'name_key',
  'text_key',
  'session_epoch',
  'room_version',
  'style_version',
  'computed_at',
  'claimed_at',
  'endpoint_hash',
  'provider_id',
])
/** Whole columns of one table that hold a secret under a plain name. */
const HIDDEN_HERE = new Set(['operator.licence.body', 'platform.file.permission'])

export const isHidden = (table: string, column: string): boolean =>
  SECRET.test(column) || NEVER.has(column) || HIDDEN_HERE.has(`${table}.${column}`)

/** Worked out from other records, or moved by a process of several steps: set back on their own page, not here. */
const NOT_BY_HAND_TABLES = new Set([
  'platform.counter',
  'platform.file',
  'stock.average',
  'stock.delivery_cost',
  'guests.referral',
  'guests.call_attempt',
  'ordering.surplus_order',
  'stock.transfer',
  'stock.transfer_line',
  'guests.invoice_fact',
  'guests.credit_fact',
  'guests.habit',
  'guests.slip',
  'guests.value_account',
  'guests.redemption',
  'guests.subscription',
  'guests.subscription_pause',
  'guests.health',
  'identity.recovery_code',
  'identity.sign_in_card',
  'identity.device',
  'operator.licence',
  'payments.fee_claim',
  'payments.gift_order',
  'payments.treat',
  'payments.test_session',
  'reservations.hold',
  'upkeep.help_request',
  'inbox.message',
  'segments.quote_send',
  'ordering.receipt_email',
])
const NOT_BY_HAND_COLUMNS = new Set([
  'run_mode',
  'node_id',
  'permissions',
  'builtin_role',
  'role_id',
  'user_id',
  'guest_id',
  'merged_into',
  'erased_at',
  'deleted_at',
  'unit_cost_micro',
  'owed_fils',
  'counted',
  'ahead_fils',
  'ahead_order_id',
  'order_id',
  'channels_ref',
  'status',
  'state',
])

/** The permission a person needs to set a field of this schema back. Prices ask for their own. */
const NEEDS: Readonly<Record<string, string>> = {
  catalog: 'catalog.manage_menu',
  channels: 'channels.manage',
  devices: 'devices.manage',
  floor: 'floor.manage',
  guests: 'guests.edit',
  identity: 'identity.manage_company',
  inbox: 'inbox.settings',
  insights: 'insights.manage_alerts',
  integrations: 'integrations.manage',
  ledger: 'ledger.manage',
  library: 'catalog.manage_menu',
  ordering: 'ordering.setup',
  payments: 'payments.manage',
  people: 'people.manage_staff',
  platform: 'identity.manage_company',
  publicpage: 'publicpage.manage',
  purchasing: 'purchasing.suppliers',
  reservations: 'reservations.settings',
  segments: 'segments.setup',
  stock: 'stock.manage',
}
const NEEDS_TABLE: Readonly<Record<string, string>> = {
  'catalog.price_rule': 'catalog.manage_prices',
  'catalog.promotion': 'catalog.manage_prices',
  'identity.app_user': 'identity.manage_users',
  'identity.user_role': 'identity.manage_users',
  'reservations.reservation': 'reservations.manage',
  'stock.recipe_approval': 'stock.approve_recipes',
}

/** The permission needed to set this field back, or null when it is not set back from here. */
export function neededFor(table: string, column: string): string | null {
  if (isHidden(table, column) || NOT_BY_HAND_TABLES.has(table) || NOT_BY_HAND_COLUMNS.has(column)) return null
  if (column.endsWith('price_fils')) {
    if (table.startsWith('catalog.')) return 'catalog.manage_prices'
  }
  return NEEDS_TABLE[table] ?? NEEDS[table.split('.')[0] as string] ?? null
}
