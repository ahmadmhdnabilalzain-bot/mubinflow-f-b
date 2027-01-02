import { upkeepApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { supportBundle } from '../application/bundle.ts'
import { health } from '../application/health.ts'
import { uptime } from '../application/uptime.ts'

export function upkeepRoutes(implement: Implement): void {
  implement.public(upkeepApi.uptime, ({ services }) => uptime(services))
  implement(upkeepApi.supportBundle, (ctx) => supportBundle(ctx))
  implement(upkeepApi.health, (ctx) => health(ctx))
}
