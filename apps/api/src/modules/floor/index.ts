import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from floor. */
export { listTables } from './application/tables.ts'

export const floorModule: AppModule = { name: 'floor' }
