import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from compliance. */
export const complianceModule: AppModule = { name: 'compliance' }
