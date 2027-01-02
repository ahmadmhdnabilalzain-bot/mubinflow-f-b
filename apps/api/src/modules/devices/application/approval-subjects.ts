/** What a manager is asked about, read from this module's own records. */
import { devicesApi } from '@mubinflow/contracts'
import { describeApproval } from '../../identity/index.ts'
import { creditNoteStake, invoiceStake } from '../../tax/index.ts'

export function describeDevicesApprovals(): void {
  describeApproval(devicesApi.printReceipt, async (ctx, { body }) => {
    const invoice = body.invoiceId ? await invoiceStake(ctx, body.invoiceId) : null
    const note = body.creditNoteId ? await creditNoteStake(ctx, body.creditNoteId) : null
    return invoice ?? note
  })
}
