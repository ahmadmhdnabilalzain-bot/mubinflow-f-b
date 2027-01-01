import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from catalog. */
export const catalogModule: AppModule = { name: 'catalog' }
