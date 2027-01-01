import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from stock. */
export const stockModule: AppModule = { name: 'stock' }
