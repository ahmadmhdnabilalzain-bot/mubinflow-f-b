import type { EInvoiceData } from '../domain/einvoice.ts'

export interface ProviderAnswer {
  providerId: string
  /** pending: delivered to the provider, no final answer yet. */
  status: 'pending' | 'accepted' | 'rejected'
  errors?: string[]
}

export interface ReceivedInvoice {
  providerId: string
  supplierName: string
  supplierTrn: string | null
  number: string
  date: string
  netFils: number
  vatFils: number
  totalFils: number
  /** The document as the provider gave it. Its lines, when readable, start the draft of a supplier bill. */
  data: { lines?: { description: string; netFils: number; vatFils: number }[] } & Record<string, unknown>
}

/** An accredited e-invoicing provider (ASP). Throwing means it could not be reached: the send is tried again. */
export interface EInvoiceProvider {
  readonly name: string
  /** The key makes a repeated send of the same document harmless. */
  submit(data: EInvoiceData, key: string): Promise<ProviderAnswer>
  status(providerId: string): Promise<ProviderAnswer>
  /** Supplier e-invoices addressed to this tax number. */
  receive(trn: string): Promise<ReceivedInvoice[]>
}

/**
 * Stands in until a real provider is contracted. Nothing leaves the building.
 * A buyer name containing "[reject]" is refused and "[offline]" cannot be reached, so every state can be tried.
 */
export class TestEInvoiceProvider implements EInvoiceProvider {
  readonly name = 'Test provider'
  readonly sent = new Map<string, EInvoiceData>()
  readonly inbox = new Map<string, ReceivedInvoice[]>()

  async submit(data: EInvoiceData, key: string): Promise<ProviderAnswer> {
    if (data.buyer.name.includes('[offline]')) throw new Error('The provider did not answer')
    const providerId = `test-${key}`
    if (data.buyer.name.includes('[reject]')) {
      return { providerId, status: 'rejected', errors: ['The buyer is not registered with this number'] }
    }
    this.sent.set(providerId, data)
    return { providerId, status: 'accepted' }
  }

  async status(providerId: string): Promise<ProviderAnswer> {
    return { providerId, status: 'accepted' }
  }

  async receive(trn: string): Promise<ReceivedInvoice[]> {
    return this.inbox.get(trn) ?? []
  }
}

let provider: EInvoiceProvider = new TestEInvoiceProvider()
export const einvoiceProvider = () => provider
export const useEInvoiceProvider = (next: EInvoiceProvider) => {
  provider = next
}
