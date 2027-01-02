const PERISHABLE = new Set(['meat', 'poultry', 'seafood', 'dairy'])

/** Food that a recall must be able to find again: whatever is kept cold, and the kinds that spoil or make people ill. */
export const needsBatch = (ingredient: { storage: string; category: string }) =>
  ingredient.storage !== 'ambient' || PERISHABLE.has(ingredient.category)

/**
 * The batch number written down for a delivery of such food that carries neither a batch number nor a date, so that it
 * is still kept apart and can be held back.
 */
export const ownBatchCode = (receiptNumber: number, line: number) => `D${receiptNumber}-${line + 1}`
