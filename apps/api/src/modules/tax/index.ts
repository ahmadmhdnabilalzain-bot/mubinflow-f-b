import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from tax. */
export const taxModule: AppModule = { name: 'tax' }
