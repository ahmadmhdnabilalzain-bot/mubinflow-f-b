import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from ordering. */
export const orderingModule: AppModule = { name: 'ordering' }
