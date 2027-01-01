import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from ledger. */
export const ledgerModule: AppModule = { name: 'ledger' }
