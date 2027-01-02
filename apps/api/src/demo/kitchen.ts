import { orderingApi } from '@mubinflow/contracts'
import type { DemoVenue } from './venue.ts'

/**
 * Switches on the kitchen's helpers: recipe cards, timing of dishes and the bag check. Last in the story, so that the
 * weeks behind were handed over without a check.
 */
export async function helpTheKitchen({ owner }: DemoVenue): Promise<void> {
  const settings = await owner.call(orderingApi.settings)
  await owner.call(orderingApi.saveSettings, {
    body: { ...settings, recipeCards: true, cookTogether: true, packCheck: true },
  })
}
