import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from sync. */
export const syncModule: AppModule = { name: 'sync' }
