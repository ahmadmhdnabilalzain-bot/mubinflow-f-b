import type { Point } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import type { Services } from '../../../platform/services.ts'

/**
 * A map company, when there is one. No account exists yet, so nothing here calls outside: delivery areas work from the
 * position a guest's phone gives, and this is where an address would be turned into one.
 */
export interface MapService {
  /** The position of an address near a place, or null when it is not found. */
  locate(ctx: Ctx, address: string, near: Point): Promise<Point | null>
}

const services = new WeakMap<Services, MapService>()

export const setMapService = (on: Services, map: MapService) => {
  services.set(on, map)
}

export const mapService = (ctx: Ctx): MapService | null => services.get(ctx.services) ?? null
