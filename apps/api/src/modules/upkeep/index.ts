import type { AppModule } from '../../platform/module.ts'
import { watch } from './application/watch.ts'
import { upkeepRoutes } from './http/routes.ts'

/** The only file other modules may import from upkeep. */
export { addHealthCheck, type ExtraCheck } from '../../platform/health-checks.ts'

export const upkeepModule: AppModule = {
  name: 'upkeep',
  routes: upkeepRoutes,
  schedules: [{ name: 'upkeep.watch', every: { minutes: 5 }, each: 'server', run: watch }],
}
