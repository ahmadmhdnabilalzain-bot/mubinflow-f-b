export const BUILTIN_ROLES = [
  'owner',
  'manager',
  'cashier',
  'waiter',
  'kitchen',
  'store_keeper',
  'host',
  'accountant',
  'outside_accountant',
  'partner',
  'driver',
] as const
export type BuiltinRole = (typeof BUILTIN_ROLES)[number]

/** Owners always hold every permission, so they are not listed. */
export type PermissionDefs = Record<
  string,
  { en: string; ar: string; roles: Exclude<BuiltinRole, 'owner'>[] }
>
