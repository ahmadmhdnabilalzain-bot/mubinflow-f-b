import type { Connector, Transport } from '../../../../platform/connectors/connector.ts'

export interface SiteReview {
  /** The site's own name for the review. */
  id: string
  author: string | null
  rating: number
  comment: string | null
  at: string
  /** The answer already on the site, if any. */
  reply: { text: string; at: string } | null
}

export interface ReviewSite {
  /** The newest reviews, changed ones included. */
  list(): Promise<SiteReview[]>
  /** Writes the answer, or replaces it: saying it twice is harmless. */
  reply(reviewId: string, text: string): Promise<void>
}

export interface ReviewCompany extends Connector {
  connect(values: Record<string, string>, deps: { send: Transport; now: Date }): ReviewSite
}
