/**
 * What of an address may be written to the log. Private links carry their key in the address, and searches carry names
 * and phone numbers; whoever reads the log of a server must get neither.
 */
const PRIVATE_AFTER =
  /(\/(?:receipt|manage|unsubscribe|meal-plan|join|feedback|bill|do-not-call|rate|pickup|t|track|supplier-order|supplier|sale-folder|public\/dealroom|public\/portal|public\/orders|public\/nightlife\/[^/?]+\/orders|public\/nightlife\/[^/?]+\/car|car\/[^/?]+|public\/nightlife\/[^/?]+\/coat|coat\/[^/?]+|payments\/(?:return|pay-page)\/[^/?]+|gift-cards\/[^/?]+\/orders)\/)[^/?]+/g
/** A quotation names its branch first, and the key after it. */
const QUOTE_KEY = /(\/quote\/[^/?]+\/)[^/?]+/g

export function safeUrl(url: string): string {
  const [path = '', query] = url.split('?', 2)
  const hidden = path.replace(PRIVATE_AFTER, '$1***').replace(QUOTE_KEY, '$1***')
  return query === undefined ? hidden : `${hidden}?***`
}
