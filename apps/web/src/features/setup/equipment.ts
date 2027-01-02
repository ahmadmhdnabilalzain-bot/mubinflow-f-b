import type { VenueType } from '@mubinflow/contracts'

/** What a venue may have to buy. What each must be able to do is written under `equipment:<key>.must`. */
export const DEVICES = [
  'till',
  'printer',
  'drawer',
  'router',
  'server',
  'kitchen_screen',
  'kitchen_printer',
  'customer_screen',
  'scanner',
  'scale',
  'label_printer',
  'terminal',
] as const
export type Device = (typeof DEVICES)[number]

export type Need = 'needed' | 'useful'

/** Every venue sells on a screen, prints, takes cash and cards, and needs a line out. */
const EVERYWHERE: Partial<Record<Device, Need>> = {
  till: 'needed',
  printer: 'needed',
  drawer: 'needed',
  router: 'needed',
  terminal: 'needed',
  server: 'useful',
}

const ALSO: Record<VenueType, Partial<Record<Device, Need>>> = {
  restaurant: { kitchen_screen: 'useful', kitchen_printer: 'useful', customer_screen: 'useful' },
  cafe: { customer_screen: 'useful', label_printer: 'useful', scanner: 'useful' },
  bakery: { scale: 'needed', label_printer: 'useful', scanner: 'useful', customer_screen: 'useful' },
  bar: { kitchen_printer: 'useful', scanner: 'useful' },
  lounge: { kitchen_printer: 'useful', kitchen_screen: 'useful' },
  nightclub: { server: 'needed', scanner: 'useful', kitchen_printer: 'useful' },
  shisha: { kitchen_screen: 'useful' },
  cloud_kitchen: { kitchen_screen: 'needed', label_printer: 'useful', drawer: 'useful' },
  food_truck: { customer_screen: 'useful' },
  catering: { label_printer: 'useful' },
  hotel_outlet: { server: 'needed', kitchen_screen: 'useful', kitchen_printer: 'useful' },
  beach_club: { server: 'needed', kitchen_printer: 'useful' },
  canteen: { scanner: 'useful', scale: 'useful', customer_screen: 'useful' },
  store: { scanner: 'useful', scale: 'useful' },
}

/** The list for a venue that is of these kinds: needed wins over useful, in the order of DEVICES. */
export function equipmentFor(types: readonly VenueType[]): { device: Device; need: Need }[] {
  const kinds = types.length > 0 ? types : (['restaurant'] as const)
  return DEVICES.flatMap((device) => {
    // A kind may say that something needed elsewhere is only useful to it, as a drawer is to a cloud kitchen.
    const needs = kinds.flatMap((kind) => ALSO[kind][device] ?? EVERYWHERE[device] ?? [])
    if (needs.length === 0) return []
    return [{ device, need: needs.includes('needed') ? ('needed' as const) : ('useful' as const) }]
  })
}
