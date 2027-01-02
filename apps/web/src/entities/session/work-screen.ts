import type { Device, Permission } from '@mubinflow/contracts'

/**
 * The work screens a paired device is for, best first: a person without the right for one is taken to the next.
 * The guest's display has no sign-in, and a bridge has no screen.
 */
const SCREENS: Partial<Record<Device['kind'], readonly (readonly [Permission, string])[]>> = {
  till: [
    ['payments.take', '/pos/till'],
    ['ordering.take_orders', '/pos'],
  ],
  waiter: [['ordering.take_orders', '/pos']],
  kitchen: [['ordering.run_kitchen', '/pos/kitchen']],
  door: [['nightlife.door', '/pos/door']],
}

/** Where somebody who has just signed in on this kind of device belongs. */
export function screenAfterSignIn(kind: string | null, held: ReadonlySet<string>): string {
  const screens = SCREENS[kind as Device['kind']] ?? []
  return screens.find(([permission]) => held.has(permission))?.[1] ?? '/'
}

/**
 * Where somebody who signed in with their e-mail belongs. Whoever may see the dashboard runs the business and
 * stays in the office. The others work the floor; a cashier is told from a waiter by also sending out deliveries.
 */
const FLOOR: readonly (readonly [readonly Permission[], string])[] = [
  [['payments.take', 'channels.dispatch'], '/pos/till'],
  [['ordering.take_orders'], '/pos'],
  [['payments.take'], '/pos/till'],
  [['ordering.run_kitchen'], '/pos/kitchen'],
  [['nightlife.door'], '/pos/door'],
  // A driver has nothing else on the floor.
  [['channels.deliveries'], '/pos/my-deliveries'],
]

export function screenAfterEmailSignIn(held: ReadonlySet<string>): string {
  if (held.has('insights.view')) return '/'
  return FLOOR.find(([needed]) => needed.every((permission) => held.has(permission)))?.[1] ?? '/'
}
