import { startAiJobs } from '../../platform/ai/ask.ts'
import type { AppModule } from '../../platform/module.ts'
import { aiRoutes } from './http/routes.ts'

/** The settings page of the shared model service in platform/ai, and the loop that does its queued work. */
export const aiModule: AppModule = {
  name: 'ai',
  routes: aiRoutes,
  start: async (services) => startAiJobs(services),
}
