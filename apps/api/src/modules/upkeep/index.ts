import type { AppModule } from '../../platform/module.ts'
import { startBeating } from './application/uptime.ts'
import { watch } from './application/watch.ts'
import { upkeepRoutes } from './http/routes.ts'

export { addHealthCheck, type ExtraCheck } from '../../platform/health-checks.ts'
/** The only file other modules may import from upkeep. */

export const upkeepModule: AppModule = {
  name: 'upkeep',
  routes: upkeepRoutes,
  async start(services) {
    const stop = startBeating(services)
    return async () => stop()
  },
  schedules: [{ name: 'upkeep.watch', every: { minutes: 5 }, each: 'server', run: watch }],
}
