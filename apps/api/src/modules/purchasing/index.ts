import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from purchasing. */
export const purchasingModule: AppModule = { name: 'purchasing' }
