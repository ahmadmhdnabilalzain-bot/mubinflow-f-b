import type { Result } from '../types.ts'

/**
 * A maker of card machines, seen from the venue. One file in makers/ declares one; registry.ts finds them.
 *
 * The rule every driver keeps: a card is charged once for one reference. When an answer is lost, the machine (or its
 * maker's service) is asked what happened before anything else, and "unsure" is said when it cannot tell. "declined"
 * and "cancelled" are only said when the other side said so: either one lets the cashier try the card again.
 */
export interface TerminalMaker {
  /** Lower case, digits and "_". Stored with the machine: never change it. */
  id: string
  name: Words
  /** What the venue types in, from its own account with the maker or its bank. */
  fields: MakerField[]
  /** How the machine is found: its address on the venue's network, or only through the fields (a cloud service). */
  reach: 'address' | 'cloud'
  can: TerminalAbilities
  /**
   * False until somebody has tried this driver with a real machine or a real test account: the owner is told so.
   * Also false when a part of the interface could not be confirmed from the maker's own documents or library.
   */
  confirmed: boolean
  /** Where the interface was taken from, with the date it was read. */
  sources: string[]
  /** Approves payments nobody made: never offered on a live system. */
  practice?: boolean
  connect(machine: MachineSetup, deps: TerminalDeps): Terminal
}

export interface Words {
  en: string
  ar: string
}

export interface MakerField {
  key: string
  label: Words
  hint?: Words
  secret: boolean
  optional?: boolean
  /** A fixed choice instead of typing. */
  options?: { value: string; label: Words }[]
}

export interface TerminalAbilities {
  sale: boolean
  /** Stop a sale that is still waiting for the card. */
  cancel: boolean
  /** Ask what became of a sale whose answer was lost. */
  inquiry: boolean
  refund: boolean
  /** Undo a sale of the same day, before the bank settles it. */
  void: boolean
  /** The machine asks the guest for a tip and says how much it was. */
  tip: boolean
  preauth: boolean
}

export interface MachineSetup {
  /** host or host:port. Empty for a machine reached through its maker's service. */
  address: string
  values: Record<string, string>
  /** The maker's own practice account: no money moves. */
  testMode: boolean
}

export interface TerminalDeps {
  fetch: typeof fetch
  /** Waiting between two questions about one payment. Tests do not wait. */
  sleep: (ms: number) => Promise<void>
  /** What a driver must remember about a payment, such as the maker's own number for it. Kept on disk. */
  notes: { get(key: string): string | undefined; set(key: string, value: string): void }
  /** The address of the MubinFlow server, for makers that demand an address to send notices to. */
  server: string
}

/** `reference` is the payment's own number: asking twice about it must not charge twice. */
export interface Terminal {
  sale(reference: string, amountFils: number): Promise<Result>
  cancel(reference: string): Promise<Result>
  inquire(reference: string): Promise<Result>
  /** `slip` is what sale() gave back for the payment being refunded. */
  refund?(reference: string, slip: string, amountFils: number): Promise<Result>
  void?(slip: string): Promise<Result>
}
