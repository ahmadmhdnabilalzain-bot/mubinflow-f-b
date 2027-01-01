import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from insights. */
export const insightsModule: AppModule = { name: 'insights' }
