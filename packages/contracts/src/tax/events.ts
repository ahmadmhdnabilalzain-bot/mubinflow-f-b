import type { EventDefs } from '../shared/event.ts'
import { CreditNoteDocument, InvoiceDocument } from './index.ts'

/** Events this module announces. Names start with "tax.". */
export const taxEvents = {
  /** The one event for "a sale happened": ledger, guests, loyalty and reports all start from it. */
  'tax.invoice_issued': InvoiceDocument,
  'tax.credit_note_issued': CreditNoteDocument,
} satisfies EventDefs
