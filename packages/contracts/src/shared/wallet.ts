import { z } from 'zod'

/** How a card is added to a phone's wallet. Null: that wallet is not set up here. */
export const WalletLinks = z.object({
  /** An Apple Wallet file, base64. */
  apple: z.string().nullable(),
  /** The address that saves it to Google Wallet. */
  google: z.string().nullable(),
  /** The seller has not entered the keys: to try the screens, not for a phone. */
  practice: z.boolean(),
})
export type WalletLinks = z.infer<typeof WalletLinks>
