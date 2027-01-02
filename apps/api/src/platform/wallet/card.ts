/** A card a guest keeps on their phone: what every wallet shows of it. */
export interface WalletCard {
  kind: 'loyalty' | 'gift_card' | 'pass' | 'booking'
  /** Stays the same for the same card, so that adding it again replaces it. */
  serial: string
  venue: string
  title: string
  language: 'en' | 'ar'
  /** What the till reads from the screen. Left out where there is nothing to scan. */
  barcode?: string
  /** What the card says, in the order it says it. The first is the large one. */
  fields: { key: string; label: string; value: string }[]
  /** After this the wallet puts it away. */
  expiresAt?: string
  /** The venue's own colour, as #rrggbb. */
  color?: string | null
}
