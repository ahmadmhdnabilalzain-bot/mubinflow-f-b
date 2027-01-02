import { upkeepApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { health } from '../application/health.ts'

export function upkeepRoutes(implement: Implement): void {
  implement(upkeepApi.health, (ctx) => health(ctx))
}
