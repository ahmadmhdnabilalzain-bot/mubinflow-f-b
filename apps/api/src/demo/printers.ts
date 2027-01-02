import { devicesApi, type PeripheralInput } from '@mubinflow/contracts'
import type { DemoVenue } from './venue.ts'

/**
 * A kitchen printer and a receipt printer with its drawer, both for practice: nothing is printed, and their pages can
 * be looked at on screen.
 */
export async function addPrinters(venue: DemoVenue): Promise<void> {
  const add = (name: string, routes: PeripheralInput['routes'], drawer: boolean) =>
    venue.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'printer', name, connection: 'test', address: '', routes, drawer },
    })
  const route = (use: 'kitchen' | 'receipt' | 'report') => ({
    use,
    stationIds: [],
    areas: [],
    channels: [],
    tillIds: [],
    copies: 1,
  })
  await add('Kitchen printer', [route('kitchen')], false)
  await add('Counter printer', [route('receipt'), route('report')], true)
}
