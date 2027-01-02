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
