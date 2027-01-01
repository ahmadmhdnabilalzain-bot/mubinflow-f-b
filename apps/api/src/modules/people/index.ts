import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from people. */
export const peopleModule: AppModule = { name: 'people' }
