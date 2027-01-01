import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from nightlife. */
export const nightlifeModule: AppModule = { name: 'nightlife' }
