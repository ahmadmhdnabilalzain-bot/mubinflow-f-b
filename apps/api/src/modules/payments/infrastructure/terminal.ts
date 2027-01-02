import type { Services } from '../../../platform/services.ts'

export interface TerminalAnswer {
  /** unsure: the terminal did not say. The card may or may not have been charged. */
  result: 'approved' | 'declined' | 'unsure'
  /** The number on the slip. */
  slip?: string
}

/**
 * A card terminal the till can send amounts to. The package for devices puts a real one in with setCardTerminal;
 * until then the built-in one answers, and a stand-alone terminal is typed by hand.
 */
export interface CardTerminal {
  sale(input: { attemptId: string; amountFils: number }): Promise<TerminalAnswer>
  /** What became of an earlier sale. */
  inquire(attemptId: string): Promise<TerminalAnswer>
}

/** For development and tests: an amount ending in 13 fils gets no answer, one ending in 51 is declined. */
const builtIn: CardTerminal = {
  async sale({ attemptId, amountFils }) {
    if (amountFils % 100 === 13) return { result: 'unsure' }
    if (amountFils % 100 === 51) return { result: 'declined' }
    return { result: 'approved', slip: `TEST-${attemptId.slice(-6)}` }
  },
  async inquire() {
    return { result: 'unsure' }
  },
}

let installed: CardTerminal | null = null

export function setCardTerminal(terminal: CardTerminal | null): void {
  installed = terminal
}

export function cardTerminal(services: Services): CardTerminal {
  if (installed) return installed
  // The built-in one approves cards that were never read: never in production.
  if (services.config.env === 'production') {
    return { sale: async () => ({ result: 'unsure' }), inquire: async () => ({ result: 'unsure' }) }
  }
  return builtIn
}

export const terminalAvailable = (services: Services) =>
  installed !== null || services.config.env !== 'production'
