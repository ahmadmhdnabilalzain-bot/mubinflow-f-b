import { catalogApi, devicesApi, type PeripheralInput } from '@mubinflow/contracts'
import type { DemoVenue } from './venue.ts'

/** Something sold by weight, so that there is something to weigh and label. Nobody orders it in the story. */
async function addDeli({ owner, brandId }: DemoVenue): Promise<void> {
  const [menu] = await owner.call(catalogApi.listMenus)
  if (!menu) throw new Error('The demo has no menu')
  const result = await owner.call(catalogApi.importItems, {
    body: {
      brandId,
      menuId: menu.id,
      apply: true,
      rows: [
        {
          section: 'Deli counter',
          sectionAr: 'ركن المقبلات',
          name: 'Marinated olives',
          nameAr: 'زيتون متبّل',
          price: '60',
          type: 'food',
          soldBy: 'weight',
          allergensConfirmed: 'yes',
        },
      ],
    },
  })
  if (!result.applied) throw new Error('The weighed item was not accepted')
  await owner.call(catalogApi.publishMenu, { params: { id: menu.id } })
}

/**
 * Printers for the kitchen, the counter and labels, all for practice: nothing is printed, and their pages can be looked
 * at on screen.
 */
export async function addPrinters(venue: DemoVenue): Promise<void> {
  const add = (name: string, routes: PeripheralInput['routes'], drawer: boolean) =>
    venue.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'printer', name, connection: 'test', address: '', routes, drawer },
    })
  const route = (use: 'kitchen' | 'receipt' | 'report' | 'label') => ({
    use,
    stationIds: [],
    areas: [],
    channels: [],
    tillIds: [],
    copies: 1,
  })
  await addDeli(venue)
  await add('Kitchen printer', [route('kitchen')], false)
  await add('Counter printer', [route('receipt'), route('report')], true)
  await add('Label printer', [route('label')], false)
}
