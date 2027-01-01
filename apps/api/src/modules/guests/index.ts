import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from guests. */
export const guestsModule: AppModule = { name: 'guests' }
