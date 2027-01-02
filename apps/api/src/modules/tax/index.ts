import type { AppModule } from '../../platform/module.ts'

/** The only file other modules may import from tax. */
export { feeProfile } from './application/fee-profile.ts'
export { issueInvoice } from './application/issue-invoice.ts'
export { reserveSeries, startNewSeries, startSeriesAfterRestore } from './application/number-series.ts'
export { type TaxedDocument, taxDocument } from './domain/totals.ts'

export const taxModule: AppModule = { name: 'tax' }
