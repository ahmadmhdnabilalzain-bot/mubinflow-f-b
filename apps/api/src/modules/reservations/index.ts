import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from reservations. */
export const reservationsModule: AppModule = { name: 'reservations' }
