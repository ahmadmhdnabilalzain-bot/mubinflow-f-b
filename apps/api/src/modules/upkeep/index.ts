import { provideDrills } from '../../platform/drills.ts'
import type { AppModule } from '../../platform/module.ts'
import { restoreDrills } from './application/drills.ts'
import { startBeating } from './application/uptime.ts'
import { watch } from './application/watch.ts'
import { upkeepRoutes } from './http/routes.ts'

export { addHealthCheck, type ExtraCheck } from '../../platform/health-checks.ts'
export { updateTakenBack } from './application/updates.ts'

/** The only file other modules may import from upkeep. */

provideDrills(restoreDrills)

export const upkeepModule: AppModule = {
  name: 'upkeep',
  routes: upkeepRoutes,
  async start(services) {
    const stop = startBeating(services)
    return async () => stop()
  },
  schedules: [{ name: 'upkeep.watch', every: { minutes: 5 }, each: 'server', run: watch }],
}
