import type { AppModule } from '../../platform/module.ts'
import { startBeating } from './application/uptime.ts'
import { watch } from './application/watch.ts'
import { upkeepRoutes } from './http/routes.ts'

/** The only file other modules may import from upkeep. */
export { addBundleSection, addHealthCheck, type ExtraCheck } from './application/extra-checks.ts'

export const upkeepModule: AppModule = {
  name: 'upkeep',
  routes: upkeepRoutes,
  async start(services) {
    const stop = startBeating(services)
    return async () => stop()
  },
  schedules: [{ name: 'upkeep.watch', every: { minutes: 5 }, each: 'server', run: watch }],
}
