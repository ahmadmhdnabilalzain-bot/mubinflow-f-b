import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from payments. */
export const paymentsModule: AppModule = { name: 'payments' }
