import type { WalletLinks } from '@mubinflow/contracts'
import type { Services } from '../services.ts'
import { zip } from '../zip.ts'
import { applePass } from './apple.ts'
import type { WalletCard } from './card.ts'
import { googleSaveUrl } from './google.ts'

export type { WalletCard } from './card.ts'

/**
 * A card for both wallets, with the seller's keys. Until they are entered, a system that is not live makes practice
 * cards that no phone accepts, and a live one offers nothing.
 */
export async function walletLinks(services: Services, card: WalletCard, at: Date): Promise<WalletLinks> {
  const { apple, google } = services.config.wallet
  const practice = services.config.env !== 'production'
  let pass: string | null = null
  if (apple || practice) {
    const files = applePass(card, apple, at)
    const parts: Buffer[] = []
    for await (const part of zip(
      (async function* () {
        yield* files
      })(),
    )) {
      parts.push(part)
    }
    pass = Buffer.concat(parts).toString('base64')
  }
  return {
    apple: pass,
    google: google || practice ? googleSaveUrl(card, google, services.guestUrl()) : null,
    practice: (pass !== null && !apple) || (!google && practice),
  }
}
